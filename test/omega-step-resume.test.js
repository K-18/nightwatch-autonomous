import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createOmega,
  tool,
  defineWorkflow,
  toolStep,
  FileWorkflowRunStore,
  createWorkflowCheckpointer,
  workflowRunStoreToolJournal
} from '@future-agi/omega-core';

test('Native Omega workflow resumes mid-job from FileWorkflowRunStore with 0 repeated completed steps', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-omega-step-resume-'));
  try {
    const store = new FileWorkflowRunStore(path.join(tmp, 'wf-runs.json'));
    const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync' });
    const threadId = 'step-resume-thread-1';
    const journal = workflowRunStoreToolJournal(store, threadId);

    const counts = { s1: 0, s2: 0, s3: 0, s4: 0, s5: 0 };
    let crashStep3Once = true;
    const schema = { type: 'object', additionalProperties: true };

    const t1 = tool({ name: 'sonar_scout', description: 'Step 1', inputSchema: schema, execute: async () => { counts.s1 += 1; return { step: 1, ok: true }; } });
    const t2 = tool({ name: 'omega_triage', description: 'Step 2', inputSchema: schema, execute: async () => { counts.s2 += 1; return { step: 2, ok: true }; } });
    const t3 = tool({
      name: 'tirion_fixer',
      description: 'Step 3',
      inputSchema: schema,
      execute: async () => {
        counts.s3 += 1;
        if (crashStep3Once) {
          crashStep3Once = false;
          throw new Error('SIMULATED_MID_STEP_3_CRASH');
        }
        return { step: 3, ok: true };
      }
    });
    const t4 = tool({ name: 'worktree_verifier', description: 'Step 4', inputSchema: schema, execute: async () => { counts.s4 += 1; return { step: 4, ok: true }; } });
    const t5 = tool({ name: 'ollie_reporter', description: 'Step 5', inputSchema: schema, execute: async () => { counts.s5 += 1; return { step: 5, ok: true }; } });

    const wf = defineWorkflow({
      id: 'nightwatch-step-resume-test',
      name: 'nightwatch-step-resume-test',
      steps: [toolStep('s1', t1), toolStep('s2', t2), toolStep('s3', t3), toolStep('s4', t4), toolStep('s5', t5)]
    });

    const app = createOmega({ tools: [t1, t2, t3, t4, t5], journal });
    const first = await app.runWorkflow(wf, { cycle: 1 }, { threadId, checkpointer });
    assert.equal(first.status, 'failed');
    assert.deepEqual(counts, { s1: 1, s2: 1, s3: 1, s4: 0, s5: 0 });

    const storedRuns = await store.listByThread(threadId);
    const rec = storedRuns.at(-1);
    assert.ok(rec?.run?.checkpoints?.length >= 2, 'Expected Omega sync checkpoints persisted on disk');

    const resumed = await app.resumeWorkflow(wf, { cycle: 1 }, {
      checkpoint: rec.run.checkpoints.at(-1),
      previousSteps: rec.run.steps,
      previousCheckpoints: rec.run.checkpoints
    });
    assert.equal(resumed.status, 'succeeded');
    assert.deepEqual(counts, { s1: 1, s2: 1, s3: 2, s4: 1, s5: 1 });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});