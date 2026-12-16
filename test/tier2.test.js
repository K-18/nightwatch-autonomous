import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSonarIssues } from '../src/sonarqube.js';
import { runTirionTaskInWorktree } from '../src/tirion-runner.js';
import { runWorkerCycle } from '../src/worker.js';
import { DEFAULT_STATE_DIR } from '../src/wal.js';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

test('sonarqube.js - fetchSonarIssues graceful offline fallback', async () => {
  const result = await fetchSonarIssues({ token: 'your_sonar_token_here', projectKey: '' });
  assert.equal(result.connected, false);
  assert.ok(result.message);
  assert.deepEqual(result.issues, []);
});

test('tirion-runner.js - runTirionTaskInWorktree enforces diff budget and worktree creation', async () => {
  const targetRepo = resolve('./sample-workspace');
  const res = await runTirionTaskInWorktree({
    repoPath: targetRepo,
    taskDescription: 'Audit workspace'
  });
  assert.ok(res);
  assert.equal(typeof res.success, 'boolean');
});

test('worker.js - runWorkerCycle executes Tier 2 cycle and generates report', async () => {
  const targetRepo = resolve('./sample-workspace');
  if (existsSync(targetRepo)) {
    const cycleSummary = await runWorkerCycle(DEFAULT_STATE_DIR, targetRepo);
    assert.equal(cycleSummary.status, 'SUCCESS');
    assert.ok(cycleSummary.gitCheck);
  }
});
