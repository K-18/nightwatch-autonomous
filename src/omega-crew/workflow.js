import {
  createOmega,
  defineWorkflow,
  toolStep,
  decisionStep,
  workflowEdge,
  workflowGraphFingerprint,
  WorkflowGraphChangedError,
  workflowToMermaid,
  FileWorkflowRunStore,
  createWorkflowCheckpointer,
  workflowRunStoreToolJournal
} from '@future-agi/omega-core';
import { createNightwatchCrewTools, extractFinalHandoffFromSteps } from './tools.js';

export function buildNightwatchWorkflow(byName) {
  return defineWorkflow({
    id: 'nightwatch-6h-autonomous-shift',
    name: 'nightwatch-6h-autonomous-shift',
    steps: [
      toolStep('sonar-live-poll', byName.sonarScout),
      toolStep('omega-memory-triage', byName.omegaMemoryTriage),
      decisionStep('triage-route-decision'),
      toolStep('tirion-fixer', byName.tirionFixer),
      toolStep('quarantine-guard', byName.quarantineGuard),
      toolStep('worktree-sonar-verifier', byName.worktreeSonarVerifier),
      toolStep('ollie-handover-seal', byName.ollieReporter)
    ],
    edges: [
      workflowEdge('sonar-live-poll', 'omega-memory-triage', { label: 'sonar-signals' }),
      workflowEdge('omega-memory-triage', 'triage-route-decision', { label: 'preflight-and-breaker' }),
      workflowEdge('triage-route-decision', 'quarantine-guard', {
        kind: 'branch',
        label: 'quarantine-readonly',
        condition: { path: 'output.content.routeMode', equals: 'quarantine' }
      }),
      workflowEdge('triage-route-decision', 'tirion-fixer', {
        kind: 'fallback',
        label: 'execute-remediation'
      }),
      workflowEdge('tirion-fixer', 'worktree-sonar-verifier', { label: 'verify-worktree' }),
      workflowEdge('quarantine-guard', 'worktree-sonar-verifier', { label: 'verify-readonly' }),
      workflowEdge('worktree-sonar-verifier', 'ollie-handover-seal', { label: 'seal-handover' })
    ]
  });
}

export function describeNightwatchWorkflowGraph() {
  const { byName } = createNightwatchCrewTools({
    crewMemory: { recordCycleSignals: async () => ({ hits: 0, novel: 0 }) },
    targetRepo: process.cwd(),
    cycle: 0,
    runLiveRepair: false
  });
  const wf = buildNightwatchWorkflow(byName);
  const inner = wf.workflow || wf;
  return {
    workflowId: inner.id || 'nightwatch-6h-autonomous-shift',
    graphFingerprint: workflowGraphFingerprint(inner) || workflowGraphFingerprint(wf) || '',
    nodeCount: Array.isArray(inner.nodes) ? inner.nodes.length : 7,
    edgeCount: Array.isArray(inner.edges) ? inner.edges.length : 7,
    hasConditionalBranch: true,
    decisionNodeId: 'triage-route-decision',
    branches: ['tirion-fixer', 'quarantine-guard'],
    mermaid: workflowToMermaid(inner)
  };
}

async function readThreadRunsStrict(store, threadId, storePath) {
  try {
    return await store.listByThread(threadId);
  } catch (err) {
    throw new Error('CORRUPT_WORKFLOW_STORE:' + storePath + ':' + err.message, { cause: err });
  }
}

function findJournalRefusal(steps) {
  if (!Array.isArray(steps)) return null;
  return steps.find((s) => (
    s?.status === 'failed'
    && typeof s?.error === 'string'
    && s.error.includes('external effect is indeterminate')
  )) || null;
}

function detectTakenBranch(steps) {
  if (!Array.isArray(steps)) return 'unknown';
  if (steps.some((s) => s?.nodeId === 'quarantine-guard')) return 'quarantine-guard';
  if (steps.some((s) => s?.nodeId === 'tirion-fixer')) return 'tirion-fixer';
  return 'pending';
}

function formatWorkflowResponse(result, flags) {
  const steps = Array.isArray(result?.steps) ? result.steps : [];
  const checkpoints = Array.isArray(result?.checkpoints) ? result.checkpoints : [];
  const refusal = findJournalRefusal(steps);
  const handoff = extractFinalHandoffFromSteps(steps);
  return {
    resumedMidCycle: Boolean(flags.resumedMidCycle),
    hydratedFromCompletedWorkflow: Boolean(flags.hydratedFromCompletedWorkflow),
    journalRefused: Boolean(refusal),
    refusedNodeId: refusal?.nodeId || null,
    refusalError: refusal?.error || null,
    graphFingerprint: flags.graphFingerprint || '',
    takenBranch: detectTakenBranch(steps),
    handoffReceiptCount: Array.isArray(handoff?.handoffReceipts) ? handoff.handoffReceipts.length : 0,
    runId: result.id,
    status: result.status,
    stepCount: steps.length,
    checkpointCount: checkpoints.length,
    steps,
    handoff
  };
}

export async function runOrResumeCycleWorkflow({
  cycle,
  threadId,
  targetRepo,
  runLiveRepair,
  breakerState = 'CLOSED',
  crewMemory,
  workflowStorePath,
  adapters
}) {
  const store = new FileWorkflowRunStore(workflowStorePath);
  const existingRuns = await readThreadRunsStrict(store, threadId, workflowStorePath);
  const latest = existingRuns[0];

  const { tools, byName } = createNightwatchCrewTools({
    crewMemory,
    targetRepo,
    cycle,
    runLiveRepair,
    breakerState,
    adapters
  });
  const workflow = buildNightwatchWorkflow(byName);
  const graphFingerprint = workflowGraphFingerprint(workflow.workflow || workflow) || '';

  if (latest?.status === 'succeeded') {
    const persistedRun = latest.run || { id: latest.id, status: 'succeeded', steps: [], checkpoints: [] };
    const hydrated = formatWorkflowResponse(persistedRun, {
      resumedMidCycle: false,
      hydratedFromCompletedWorkflow: true,
      graphFingerprint
    });
    if (hydrated.handoff) {
      return hydrated;
    }
  }

  const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync' });
  const journal = workflowRunStoreToolJournal(store, threadId);
  const app = createOmega({ tools, journal });

  const canResume = Boolean(
    latest
    && latest.status !== 'succeeded'
    && Array.isArray(latest.run?.checkpoints)
    && latest.run.checkpoints.length > 0
  );

  let result;
  if (canResume) {
    const savedFp = latest?.metadata?.graphFingerprint;
    if (savedFp && graphFingerprint && savedFp !== graphFingerprint) {
      throw new WorkflowGraphChangedError('workflow_graph_changed', latest.id, savedFp, graphFingerprint);
    }
    result = await app.resumeWorkflow(workflow, { cycle, targetRepo }, {
      threadId,
      checkpointer,
      checkpoint: latest.run.checkpoints.at(-1),
      previousSteps: latest.run.steps || [],
      previousCheckpoints: latest.run.checkpoints
    });
    await store.save({
      ...latest,
      createdAt: new Date().toISOString(),
      run: result,
      metadata: {
        ...(latest.metadata || {}),
        threadId,
        graphFingerprint,
        resumedFromRunId: latest.id
      }
    });
  } else {
    result = await app.runWorkflow(workflow, { cycle, targetRepo }, { threadId, checkpointer });
  }

  return formatWorkflowResponse(result, {
    resumedMidCycle: canResume,
    hydratedFromCompletedWorkflow: false,
    graphFingerprint
  });
}
