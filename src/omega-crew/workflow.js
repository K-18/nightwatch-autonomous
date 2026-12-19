import {
  createOmega,
  defineWorkflow,
  toolStep,
  FileWorkflowRunStore,
  createWorkflowCheckpointer,
  workflowRunStoreToolJournal
} from '@future-agi/omega-core';
import { createNightwatchCrewTools } from './tools.js';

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

export async function runOrResumeCycleWorkflow({
  cycle,
  threadId,
  targetRepo,
  runLiveRepair,
  crewMemory,
  workflowStorePath
}) {
  const store = new FileWorkflowRunStore(workflowStorePath);
  const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync' });
  const journal = workflowRunStoreToolJournal(store, threadId);
  const { tools, byName, shared } = createNightwatchCrewTools({ crewMemory, targetRepo, cycle, runLiveRepair });
  const workflow = buildNightwatchWorkflow(byName);
  const app = createOmega({ tools, journal });

  const existingRuns = await store.listByThread(threadId);
  const latest = existingRuns.at(-1);
  const canResume = Boolean(
    latest
    && latest.status !== 'succeeded'
    && Array.isArray(latest.run?.checkpoints)
    && latest.run.checkpoints.length > 0
  );

  let result;
  if (canResume) {
    result = await app.resumeWorkflow(workflow, { cycle, targetRepo }, {
      checkpoint: latest.run.checkpoints.at(-1),
      previousSteps: latest.run.steps || [],
      previousCheckpoints: latest.run.checkpoints
    });
  } else {
    result = await app.runWorkflow(workflow, { cycle, targetRepo }, { threadId, checkpointer });
  }

  return {
    resumedMidCycle: canResume,
    runId: result.id,
    status: result.status,
    stepCount: Array.isArray(result.steps) ? result.steps.length : 0,
    checkpointCount: Array.isArray(result.checkpoints) ? result.checkpoints.length : 0,
    steps: result.steps || [],
    shared
  };
}