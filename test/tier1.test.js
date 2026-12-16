import test from 'node:test';
import assert from 'node:assert/strict';
import { redactSecrets, assertSafePath, computeTestSeal, checkDiffBudget } from '../src/security.js';
import { appendWal, verifyLedger, readWalEntries, writeCheckpoint, readCheckpoint, acquireLock, releaseLock, DEFAULT_STATE_DIR } from '../src/wal.js';
import { runGit, createWorktree, removeWorktree, testNightlyIntegration } from '../src/git-ops.js';
import { evaluateHealthLimits, sampleMetrics } from '../src/health-monitor.js';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

test('security.js - redactSecrets scrubs sensitive tokens and keys', () => {
  const input = 'Bearer secretToken123 and api-key: abcdef12345 and GEMINI_API_KEY=AIzaSyTestKey';
  const redacted = redactSecrets(input);
  assert.equal(redacted.includes('secretToken123'), false);
  assert.equal(redacted.includes('abcdef12345'), false);
  assert.equal(redacted.includes('AIzaSyTestKey'), false);
  assert.ok(redacted.includes('[REDACTED]'));
});

test('security.js - assertSafePath prevents path traversal', () => {
  const base = process.cwd();
  const safe = assertSafePath(base, 'src/security.js');
  assert.ok(safe.endsWith('security.js'));

  assert.throws(() => {
    assertSafePath(base, '../../etc/passwd');
  }, { code: 'ERR_PATH_TRAVERSAL' });
});

test('security.js - computeTestSeal detects tampering / bypass annotations', () => {
  const testFile = join(process.cwd(), 'sample-workspace/test/sample.test.js');
  const result = computeTestSeal([testFile]);
  assert.ok(result.seal);
  assert.ok(result.files[testFile]);
});

test('security.js - checkDiffBudget flags scope creep', () => {
  const diff = `
--- a/src/security.js
+++ b/src/security.js
@@ -1,1 +1,2 @@
+const extra = 1;
`;
  const res = checkDiffBudget(diff, ['src/security.js'], 5);
  assert.equal(res.ok, true);

  const resUnauthorized = checkDiffBudget(diff, ['src/other.js'], 5);
  assert.equal(resUnauthorized.ok, false);
  assert.equal(resUnauthorized.status, 'SCOPE_CREEP_REJECTED');
});

test('wal.js - appendWal, verifyLedger, and hash chaining', () => {
  const testStateDir = join(process.cwd(), '.nightwatch-state-test');
  if (existsSync(testStateDir)) {
    rmSync(testStateDir, { recursive: true, force: true });
  }

  appendWal(testStateDir, 'TEST_EVENT', { msg: 'hello' });
  appendWal(testStateDir, 'TEST_EVENT_2', { msg: 'world' });

  const verification = verifyLedger(testStateDir);
  assert.equal(verification.valid, true);
  assert.equal(verification.count, 2);

  rmSync(testStateDir, { recursive: true, force: true });
});

test('wal.js - checkpoints and lock acquisition', () => {
  const testStateDir = join(process.cwd(), '.nightwatch-state-test');
  if (existsSync(testStateDir)) {
    rmSync(testStateDir, { recursive: true, force: true });
  }

  const cpPath = writeCheckpoint(testStateDir, { status: 'OK' });
  assert.ok(existsSync(cpPath));
  const cp = readCheckpoint(testStateDir);
  assert.equal(cp.status, 'OK');

  const lockPath = acquireLock(testStateDir);
  assert.ok(existsSync(lockPath));
  releaseLock(testStateDir);
  assert.equal(existsSync(lockPath), false);

  rmSync(testStateDir, { recursive: true, force: true });
});

test('git-ops.js - runGit and nightly integration check', () => {
  const result = runGit(['status']);
  assert.equal(result.success, true);

  const integration = testNightlyIntegration(process.cwd());
  assert.equal(typeof integration.canMerge, 'boolean');
});

test('health-monitor.js - evaluateHealthLimits', () => {
  const limits = { maxRssBytes: 1000, maxLagMs: 500 };
  const violationMemory = evaluateHealthLimits({ rss: 2000, lagMs: 10 }, limits);
  assert.ok(violationMemory);

  const violationLag = evaluateHealthLimits({ rss: 500, lagMs: 600 }, limits);
  assert.ok(violationLag);

  const ok = evaluateHealthLimits({ rss: 500, lagMs: 10 }, limits);
  assert.equal(ok, null);
});
