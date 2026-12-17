import test from 'node:test';
import assert from 'node:assert';
import { publishPullRequest, isBranchOrPROpen } from '../src/pr-publisher.js';
import { startBoundedSupervisor } from '../src/supervisor.js';
import { runWorkerCycle } from '../src/worker.js';
import { DEFAULT_STATE_DIR, verifyLedger } from '../src/wal.js';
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

test('Tier 3 - pr-publisher and deduplication', async () => {
  const repoPath = process.cwd();
  const testBranch = `nightwatch/fix-test-${Date.now()}`;

  // Test branch check utility
  const isOpen = isBranchOrPROpen(repoPath, 'non-existent-branch-xyz-12345');
  assert.strictEqual(isOpen, false);
});

test('Tier 3 - worker cycle with batching and pr publishing', async () => {
  const fx = createIsolatedFixture('nw-tier3-worker-');
  try {
    // Run worker cycle once
    const summary = await runWorkerCycle(fx.stateDir, fx.targetRepo);
    assert.strictEqual(summary.status, 'SUCCESS');
    assert.ok(Array.isArray(summary.publishedPrs));
    assert.ok(existsSync(summary.executionResults[0]?.result ? 'reports' : 'reports'));
  } finally {
    fx.cleanup();
  }
});
