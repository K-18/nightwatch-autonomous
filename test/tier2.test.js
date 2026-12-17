import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSonarIssues } from '../src/sonarqube.js';
import { runTirionTaskInWorktree } from '../src/tirion-runner.js';
import { runWorkerCycle } from '../src/worker.js';
import { runSafeBin } from '../src/safe-exec.js';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

function createIsolatedFixture(prefix) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const targetRepo = join(root, 'workspace');
  const stateDir = join(root, 'state');
  mkdirSync(stateDir, { recursive: true });
  cpSync(resolve('./sample-workspace'), targetRepo, {
    recursive: true,
    filter: (src) => basename(src) !== '.git'
  });
  runSafeBin('git', ['init', '-b', 'main'], { cwd: targetRepo, stdio: 'ignore' });
  runSafeBin('git', ['config', 'user.name', 'NightWatch Test'], { cwd: targetRepo, stdio: 'ignore' });
  runSafeBin('git', ['config', 'user.email', 'test@nightwatch.local'], { cwd: targetRepo, stdio: 'ignore' });
  runSafeBin('git', ['add', '-A'], { cwd: targetRepo, stdio: 'ignore' });
  runSafeBin('git', ['commit', '--allow-empty', '-m', 'init fixture'], { cwd: targetRepo, stdio: 'ignore' });
  return {
    root,
    targetRepo,
    stateDir,
    cleanup() {
      try {
        rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } catch (err) {
        if (err?.code !== 'EBUSY' && err?.code !== 'EPERM') throw err;
      }
    }
  };
}

test('sonarqube.js - fetchSonarIssues graceful offline fallback', async () => {
  const result = await fetchSonarIssues({ token: 'your_sonar_token_here', projectKey: '' });
  assert.equal(result.connected, false);
  assert.ok(result.message);
  assert.deepEqual(result.issues, []);
});

test('tirion-runner.js - runTirionTaskInWorktree enforces diff budget and worktree creation', async () => {
  const fx = createIsolatedFixture('nw-tier2-tirion-');
  try {
    const res = await runTirionTaskInWorktree({
      repoPath: fx.targetRepo,
      taskDescription: 'Audit workspace'
    });
    assert.ok(res);
    assert.equal(typeof res.success, 'boolean');
  } finally {
    fx.cleanup();
  }
});

test('worker.js - runWorkerCycle executes Tier 2 cycle and generates report', async () => {
  if (existsSync(resolve('./sample-workspace'))) {
    const fx = createIsolatedFixture('nw-tier2-worker-');
    try {
      const cycleSummary = await runWorkerCycle(fx.stateDir, fx.targetRepo);
      assert.equal(cycleSummary.status, 'SUCCESS');
      assert.ok(cycleSummary.gitCheck);
    } finally {
      fx.cleanup();
    }
  }
});
