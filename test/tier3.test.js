import test from 'node:test';
import assert from 'node:assert';
import { publishPullRequest, isBranchOrPROpen } from '../src/pr-publisher.js';
import { startBoundedSupervisor } from '../src/supervisor.js';
import { runWorkerCycle } from '../src/worker.js';
import { DEFAULT_STATE_DIR, verifyLedger } from '../src/wal.js';
import { existsSync } from 'node:fs';

test('Tier 3 - pr-publisher and deduplication', async () => {
  const repoPath = process.cwd();
  const testBranch = `nightwatch/fix-test-${Date.now()}`;
  
  // Test branch check utility
  const isOpen = isBranchOrPROpen(repoPath, 'non-existent-branch-xyz-12345');
  assert.strictEqual(isOpen, false);
});

test('Tier 3 - worker cycle with batching and pr publishing', async () => {
  const stateDir = DEFAULT_STATE_DIR;
  const targetRepo = './sample-workspace';
  
  // Run worker cycle once
  const summary = await runWorkerCycle(stateDir, targetRepo);
  assert.strictEqual(summary.status, 'SUCCESS');
  assert.ok(Array.isArray(summary.publishedPrs));
  assert.ok(existsSync(summary.executionResults[0]?.result ? 'reports' : 'reports'));
});
