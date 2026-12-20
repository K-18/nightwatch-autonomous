import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateAndRecordCyclePromotion,
  verifyPromotionLedgerFile,
  computePromotionLedgerAnchor
} from '../src/omega-crew/omega-promotion-ledger.js';

const CLEAN_HANDOFF = {
  sonarLive: { ok: true, gate: 'OK', openIssues: 0 },
  tirionSecrets: { available: true, ok: true, outcome: 'clean', findingsCount: 0 },
  invariantFuzz: { ok: true, normalizeOk: true, sortOk: true },
  tirion: { ok: true },
  nightCrew: { ok: true }
};

test('Omega Promotion Kernel promotes clean cycle and persists verifiable JSONL ledger', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-prom-'));
  const ledgerPath = path.join(tmp, 'omega-promotion-ledger.jsonl');
  try {
    const res = evaluateAndRecordCyclePromotion({
      ledgerPath,
      cycle: 1,
      durableRunId: 'run-clean-1',
      handoff: CLEAN_HANDOFF,
      docsDrift: { ok: true, driftCount: 0 }
    });
    assert.equal(res.decision, 'promote');
    assert.equal(res.ok, true);
    assert.equal(res.chainValid, true);
    assert.equal(res.deduplicated, false);
    assert.ok(fs.existsSync(ledgerPath));

    const verified = verifyPromotionLedgerFile(ledgerPath);
    assert.equal(verified.ok, true);
    assert.equal(verified.entries, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Omega Promotion Kernel rejects promotion on leaked secrets and refuses self-authored grader', () => {
  const leaked = evaluateAndRecordCyclePromotion({
    cycle: 2,
    durableRunId: 'run-leak-2',
    handoff: {
      ...CLEAN_HANDOFF,
      tirionSecrets: { available: true, ok: false, outcome: 'findings', findingsCount: 1 }
    }
  });
  assert.equal(leaked.decision, 'reject');
  assert.equal(leaked.ok, false);

  const selfGraded = evaluateAndRecordCyclePromotion({
    cycle: 3,
    durableRunId: 'run-self-3',
    handoff: CLEAN_HANDOFF,
    producerId: 'sonarcloud-quality-gate',
    allowSelfAuthoredGrader: false
  });
  assert.notEqual(selfGraded.decision, 'promote');
});

test('PromotionLedger recovers truncated SIGKILL trailing JSONL line and deduplicates re-executed cycle', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-prom-sigkill-'));
  const ledgerPath = path.join(tmp, 'omega-promotion-ledger.jsonl');
  try {
    const first = evaluateAndRecordCyclePromotion({
      ledgerPath,
      cycle: 7,
      durableRunId: 'run-sigkill-7',
      handoff: CLEAN_HANDOFF
    });
    assert.equal(first.decision, 'promote');
    assert.equal(first.chainValid, true);

    fs.appendFileSync(ledgerPath, '{"broken_mid_sigkill":true', 'utf8');

    const replay = evaluateAndRecordCyclePromotion({
      ledgerPath,
      cycle: 7,
      durableRunId: 'run-sigkill-7',
      handoff: CLEAN_HANDOFF
    });
    assert.equal(replay.chainValid, true);
    assert.equal(replay.deduplicated, true);
    assert.equal(replay.recoveredCorruptLines, 1);

    const verified = verifyPromotionLedgerFile(ledgerPath);
    assert.equal(verified.ok, true);
    assert.equal(verified.entries, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PromotionLedger length-anchor catches newest-entry tail truncation that verifyChain() alone misses', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-promo-anchor-'));
  const ledgerPath = path.join(tmp, 'omega-promotion-ledger.jsonl');
  try {
    const cleanHandoff = {
      sonarLive: { ok: true, gate: 'OK', openIssues: 0 },
      tirionSecrets: { available: true, ok: true, outcome: 'clean', findingsCount: 0 },
      invariantFuzz: { ok: true, normalizeOk: true, sortOk: true },
      shadowCanary: { ok: true, passed: true, matched: 4, total: 4, mutationDetected: false },
      tirion: { ok: true },
      nightCrew: { ok: true }
    };
    const r1 = evaluateAndRecordCyclePromotion({ ledgerPath, cycle: 1, durableRunId: 'anchor-run', handoff: cleanHandoff });
    assert.equal(r1.decision, 'promote');
    const r2 = evaluateAndRecordCyclePromotion({ ledgerPath, cycle: 2, durableRunId: 'anchor-run', handoff: cleanHandoff });
    assert.equal(r2.decision, 'promote');

    const anchor = computePromotionLedgerAnchor(ledgerPath);
    assert.equal(anchor.entries, 2);
    assert.equal(anchor.anchorDigest.length, 64);

    const validCheck = verifyPromotionLedgerFile(ledgerPath, { expectedMinEntries: 2, expectedAnchor: anchor });
    assert.equal(validCheck.ok, true);
    assert.equal(validCheck.anchorValid, true);

    // Simulate attacker deleting the newest ledger entry (tail truncation)
    const lines = fs.readFileSync(ledgerPath, 'utf8').trim().split(/\r?\n/);
    fs.writeFileSync(ledgerPath, lines[0] + '\n', 'utf8');

    const truncatedCheck = verifyPromotionLedgerFile(ledgerPath, { expectedMinEntries: 2, expectedAnchor: anchor });
    assert.equal(truncatedCheck.chainValid, true, 'Upstream verifyChain() remains valid on tail truncation');
    assert.equal(truncatedCheck.anchorValid, false, 'Length-anchor must reject tail truncation');
    assert.equal(truncatedCheck.ok, false);
    assert.ok(truncatedCheck.anchorReason.startsWith('TAIL_TRUNCATION_DETECTED'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
