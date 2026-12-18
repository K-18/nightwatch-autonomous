import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLoopLedger, summarizeShiftLedgers } from '../src/loop-ledger.js';
import { renderAuditSummarySection } from '../src/handover-audit.js';
import { renderProMorningHandover } from '../src/handover-pro.js';
import { resolveGitBin, buildRestrictedGitEnv, runGitExecFile } from '../src/git-exec.js';

test('buildLoopLedger deduplicates targets, tracks gate recovery & failures, and hashes checkpoint', () => {
  const ledger = buildLoopLedger({
    cycle: 3,
    parentCycle: 2,
    resumedFromCheckpoint: true,
    fallbackUsed: 'ollama-local',
    omegaTargets: [
      { file: 'src/a.js', rule: 'S4036', priority: 'high' },
      { file: 'src/a.js', rule: 'S4036', priority: 'high' },
      { file: 'src/b.js', rule: 'S2871', priority: 'medium' }
    ],
    tirionResults: [
      { file: 'src/a.js', status: 'APPLIED' },
      { file: 'src/b.js', status: 'REVERTED', reason: 'test regression' }
    ],
    deferredTargets: [{ file: 'src/core.js', rule: 'S1' }],
    sonarBefore: { status: 'ERROR' },
    sonarAfter: {
      status: 'OK',
      failedConditions: [{ metricKey: 'new_security_rating', status: 'OK', actualValue: '1', errorThreshold: '1' }]
    }
  });

  assert.equal(ledger.omegaRawCount, 3);
  assert.equal(ledger.omegaDedupedCount, 2);
  assert.equal(ledger.tirionApplied, 1);
  assert.equal(ledger.tirionReverted, 1);
  assert.equal(ledger.deferredCount, 1);
  assert.equal(ledger.gateImproved, true);
  assert.equal(ledger.gateRegressed, false);
  assert.equal(ledger.checkpointHash.length, 16);
});

test('summarizeShiftLedgers detects regressions and aggregates totals accurately', () => {
  const c1 = buildLoopLedger({ cycle: 1, sonarBefore: { status: 'OK' }, sonarAfter: { status: 'ERROR' } });
  const c2 = buildLoopLedger({ cycle: 2, parentCycle: 1, resumedFromCheckpoint: true, sonarBefore: { status: 'ERROR' }, sonarAfter: { status: 'OK' } });
  const summary = summarizeShiftLedgers([c1, c2]);

  assert.equal(summary.cycles, 2);
  assert.equal(summary.resumes, 1);
  assert.equal(summary.regressions, 1);
  assert.equal(summary.improvements, 1);
  assert.equal(summary.lastGate, 'OK');
});

test('renderAuditSummarySection and renderProMorningHandover avoid mojibake and include audit rows', () => {
  const c1 = buildLoopLedger({ cycle: 1, sonarBefore: { status: 'OK' }, sonarAfter: { status: 'OK' } });
  const table = renderAuditSummarySection([c1]);
  assert.ok(table.includes('| 1 |'));
  assert.ok(table.includes(c1.checkpointHash));

  const md = renderProMorningHandover({
    shiftId: 'shift-audit',
    qualityGate: 'OK',
    restarts: 1,
    fixed: [],
    reverted: [{ file: 'src/x.js', rule: 'S1', reason: 'syntax check failed' }]
  });
  assert.ok(!md.includes('â€”'));
  assert.ok(md.includes('Auto-Reverted'));
});

test('git-exec helper builds restricted env, rejects non-array args, and resolves binary', () => {
  const bin = resolveGitBin(() => false, 'win32');
  assert.equal(bin, 'git.exe');

  const env = buildRestrictedGitEnv('win32', { SystemRoot: 'C:\\Windows' });
  assert.equal(env.GIT_TERMINAL_PROMPT, '0');
  assert.ok(!env.PATH.includes('node_modules'));

  assert.throws(() => runGitExecFile('status'), TypeError);
});
