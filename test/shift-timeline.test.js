import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildShiftCycleTimeline } from '../src/omega-crew/shift-timeline.js';
import { evaluateAndRecordCyclePromotion, computePromotionLedgerAnchor } from '../src/omega-crew/omega-promotion-ledger.js';

test('buildShiftCycleTimeline cross-joins telemetry, PromotionLedger anchor, and pull-the-plug resume markers', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-timeline-'));
  try {
    const ledgerPath = path.join(tmp, 'omega-promotion-ledger.jsonl');
    const handoff = {
      sonarLive: { ok: true, gate: 'OK', openIssues: 0 },
      tirionSecrets: { available: true, ok: true, outcome: 'clean', findingsCount: 0 },
      invariantFuzz: { ok: true, normalizeOk: true, sortOk: true },
      shadowCanary: { ok: true, passed: true, matched: 4, total: 4, mutationDetected: false },
      tirion: { ok: true },
      nightCrew: { ok: true }
    };
    evaluateAndRecordCyclePromotion({ ledgerPath, cycle: 1, durableRunId: 'tl-run', handoff });
    evaluateAndRecordCyclePromotion({ ledgerPath, cycle: 2, durableRunId: 'tl-run', handoff });
    const anchor = computePromotionLedgerAnchor(ledgerPath);

    fs.writeFileSync(path.join(tmp, 'checkpoint.json'), JSON.stringify({
      shiftId: 'shift-tl',
      omegaDurableRunId: 'tl-run',
      status: 'COMPLETED',
      totalCycles: 2,
      restarts: 1,
      resumedFromCycle: 1,
      promotionAnchor: anchor,
      merkleSeal: { root: 'a'.repeat(64) }
    }), 'utf8');

    const tRows = [
      { cycle: 1, timestamp: '2026-12-20T04:00:00.000Z', ok: true, activeWorkMs: 1200, watchWaitMs: 900000, sonarLive: { gate: 'OK', openIssues: 0 }, hotspotRadar: { topFile: 'src/dashboard.js' }, entryHash: '1'.repeat(64) },
      { cycle: 2, timestamp: '2026-12-20T04:16:00.000Z', ok: true, activeWorkMs: 1100, watchWaitMs: 0, sonarLive: { gate: 'OK', openIssues: 0 }, hotspotRadar: { topFile: 'src/dashboard.js' }, entryHash: '2'.repeat(64) }
    ];
    fs.writeFileSync(path.join(tmp, 'telemetry.jsonl'), tRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

    const logText = [
      '2026-12-20T04:15:01.000Z [RESUME] Omega FileDurableRunStore hydrated: runId=tl-run restarts=1 skipped=1/2 (0 repeated work).',
      '2026-12-20T04:15:01.050Z [CYCLE 1/2] SKIPPED_BY_OMEGA_DURABLE_STORE (runId=tl-run)'
    ].join('\n') + '\n';
    fs.writeFileSync(path.join(tmp, 'shift.log'), logText, 'utf8');

    const tl = buildShiftCycleTimeline(tmp);
    assert.equal(tl.ok, true);
    assert.equal(tl.shiftSummary.restarts, 1);
    assert.equal(tl.shiftSummary.promotionAnchorValid, true);
    assert.equal(tl.shiftSummary.promotionAnchorMode, 'CRYPTOGRAPHICALLY_ANCHORED');
    assert.equal(tl.cycles.length, 2);
    assert.equal(tl.cycles[0].skippedOnLaterResume, true);
    assert.equal(tl.cycles[1].pullThePlugBoundary, true);
    assert.equal(tl.cycles[1].promotionDecision, 'promote');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
