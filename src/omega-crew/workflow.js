import {
  createOmega,
  defineWorkflow,
  toolStep,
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
      toolStep('tirion-fixer', byName.tirionFixer),
      toolStep('worktree-sonar-verifier', byName.worktreeSonarVerifier),
      toolStep('ollie-handover-seal', byName.ollieReporter)
    ]
  });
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

function formatWorkflowResponse(result, flags) {
  const steps = Array.isArray(result?.steps) ? result.steps : [];
  const checkpoints = Array.isArray(result?.checkpoints) ? result.checkpoints : [];
  const refusal = findJournalRefusal(steps);
  return {
    resumedMidCycle: Boolean(flags.resumedMidCycle),
    hydratedFromCompletedWorkflow: Boolean(flags.hydratedFromCompletedWorkflow),
    journalRefused: Boolean(refusal),
    refusedNodeId: refusal?.nodeId || null,
    refusalError: refusal?.error || null,
    runId: result.id,
    status: result.status,
    stepCount: steps.length,
    checkpointCount: checkpoints.length,
    steps,
    handoff: extractFinalHandoffFromSteps(steps)
  };
}

export async function runOrResumeCycleWorkflow({
  cycle,
  threadId,
  targetRepo,
  runLiveRepair,
  crewMemory,
  workflowStorePath,
  adapters
}) {
  const store = new FileWorkflowRunStore(workflowStorePath);
  // FileWorkflowRunStore.listByThread returns records newest-first (see newestWorkflowThreadRuns).
  const existingRuns = await readThreadRunsStrict(store, threadId, workflowStorePath);
  const latest = existingRuns[0];

  if (latest?.status === 'succeeded') {
    const persistedRun = latest.run || { id: latest.id, status: 'succeeded', steps: [], checkpoints: [] };
    const hydrated = formatWorkflowResponse(persistedRun, {
      resumedMidCycle: false,
      hydratedFromCompletedWorkflow: true
    });
    if (hydrated.handoff) {
      return hydrated;
    }
  }

  const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync' });
  const journal = workflowRunStoreToolJournal(store, threadId);
  const { tools, byName } = createNightwatchCrewTools({
    crewMemory,
    targetRepo,
    cycle,
    runLiveRepair,
    adapters
  });
  const workflow = buildNightwatchWorkflow(byName);
  const app = createOmega({ tools, journal });

  const canResume = Boolean(
    latest
    && latest.status !== 'succeeded'
    && Array.isArray(latest.run?.checkpoints)
    && latest.run.checkpoints.length > 0
  );

  let result;
  if (canResume) {
    result = await app.resumeWorkflow(workflow, { cycle, targetRepo }, {
      threadId,
      checkpointer,
      checkpoint: latest.run.checkpoints.at(-1),
      previousSteps: latest.run.steps || [],
      previousCheckpoints: latest.run.checkpoints
    });
    // Workaround for @future-agi/omega-core v1.5.0: resumeWorkflow does not flush the resumed run back to FileWorkflowRunStore.
    await store.save({
      ...latest,
      createdAt: new Date().toISOString(),
      run: result,
      metadata: {
        ...(latest.metadata || {}),
        threadId,
        resumedFromRunId: latest.id
      }
    });
  } else {
    result = await app.runWorkflow(workflow, { cycle, targetRepo }, { threadId, checkpointer });
  }

  return formatWorkflowResponse(result, {
    resumedMidCycle: canResume,
    hydratedFromCompletedWorkflow: false
  });
}
