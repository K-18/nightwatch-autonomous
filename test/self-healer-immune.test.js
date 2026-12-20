import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireShiftLock, releaseShiftLock, runBootSelfHeal, runCycleFailureHeal } from '../src/omega-crew/self-healer.js';
import { runFiveLayerTamperLab } from '../src/omega-crew/tamper-lab.js';
import { runPromotionPreflight, evaluateAndRecordCyclePromotion, verifyPromotionLedgerFile } from '../src/omega-crew/omega-promotion-ledger.js';
import { runShadowCanaryGate } from '../src/omega-crew/tools.js';

test('Self-Healer acquires shift lock, recovers stale SIGKILL PID lock, and heals truncated JSONL tails', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-healer-'));
  try {
    const lockPath = path.join(tmp, '.shift.lock');
    fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, startedAt: '2026-01-01T00:00:00.000Z' }), 'utf8');
    fs.writeFileSync(path.join(tmp, 'telemetry.jsonl'), '{"cycle":1}\n{"truncated":true', 'utf8');

    const lock = acquireShiftLock(tmp);
    assert.equal(lock.staleLockRecovered, true);
    assert.equal(lock.pid, process.pid);

    const boot = runBootSelfHeal({ outDir: tmp, targetRepo: process.cwd() });
    assert.equal(boot.totalRemovedCorruptLines, 1);

    assert.equal(releaseShiftLock(lock), true);
    assert.equal(fs.existsSync(lockPath), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Omega simulatePromotion preflight, Shadow Canary gate, and decideRollback work end-to-end', () => {
  const canary = runShadowCanaryGate();
  assert.equal(canary.ok, true);
  assert.equal(canary.mutationDetected, false);
  assert.ok(canary.matched >= 4);

  const prePass = runPromotionPreflight({ cycle: 1, sonarLive: { ok: true, gate: 'OK', openIssues: 0 } });
  assert.equal(prePass.wouldPromote, true);

  const preBlock = runPromotionPreflight({ cycle: 2, sonarLive: { ok: false, gate: 'ERROR', openIssues: 3 } });
  assert.equal(preBlock.wouldPromote, false);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-rb-'));
  const ledgerPath = path.join(tmp, 'omega-promotion-ledger.jsonl');
  try {
    const promoted = evaluateAndRecordCyclePromotion({
      ledgerPath,
      cycle: 1,
      durableRunId: 'run-rb-1',
      handoff: {
        sonarLive: { ok: true, gate: 'OK', openIssues: 0 },
        tirionSecrets: { available: true, ok: true, outcome: 'clean', findingsCount: 0 },
        invariantFuzz: { ok: true, normalizeOk: true, sortOk: true },
        shadowCanary: canary,
        tirion: { ok: true },
        nightCrew: { ok: true }
      }
    });
    assert.equal(promoted.decision, 'promote');

    const healed = runCycleFailureHeal({
      ledgerPath,
      cycle: 2,
      durableRunId: 'run-rb-1',
      targetRepo: process.cwd(),
      previousPromotedDecisionId: promoted.ledgerEntryId,
      reason: 'simulated-cycle-2-regression'
    });
    assert.equal(healed.rollbackTriggered, true);
    assert.equal(healed.rollback.ok, true);
    assert.equal(healed.rollback.rollbackRef, promoted.ledgerEntryId);

    const verified = verifyPromotionLedgerFile(ledgerPath);
    assert.equal(verified.ok, true);
    assert.equal(verified.entries, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('6-Layer Live Cryptographic Tamper Attack Lab catches 6/6 forged evidence attacks (including PromotionLedger tail truncation)', () => {
  const report = runFiveLayerTamperLab({ shiftDir: 'runs/shift-6h-proof', repoRoot: process.cwd() });
  assert.equal(report.allDefensesHeld, true, JSON.stringify(report.attacks));
  assert.equal(report.caughtCount, 7);
  assert.equal(report.totalAttacks, 7);
  const truncAttack = report.attacks.find((a) => a.layer === 'omega-promotion-length-anchor');
  assert.ok(truncAttack && truncAttack.caught, 'Missing PromotionLedger tail-truncation defense proof');
});
