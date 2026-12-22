import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { FileDurableRunStore } from '@future-agi/omega-core';
import { reconcileShiftState, writeJsonAtomic, verifyTelemetryChain } from '../src/omega-crew/state-authority.js';
import { verifyShiftEvidenceBundle } from '../src/omega-crew/merkle-proof.js';

test('reconcileShiftState preserves circuitBreaker and lastPromotedDecisionId across Pull-the-Plug restarts', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-res-breaker-'));
  try {
    const durablePath = path.join(tmp, 'durable.json');
    const ckptPath = path.join(tmp, 'checkpoint.json');
    const store = new FileDurableRunStore(durablePath);

    const first = await reconcileShiftState({
      durableStore: store,
      ckptFile: ckptPath,
      totalCycles: 25,
      targetRepo: process.cwd(),
      fresh: true
    });
    const savedState = {
      ...first.state,
      completedCycles: [1, 2],
      lastPromotedDecisionId: 'promo_abc123',
      circuitBreaker: { state: 'OPEN', consecutiveFailures: 3, totalFailures: 3, openUntilMs: Date.now() + 60000 }
    };
    await store.checkpoint(first.state.omegaDurableRunId, { cycle: 1, ok: true });
    await store.checkpoint(first.state.omegaDurableRunId, { cycle: 2, ok: true });
    writeJsonAtomic(ckptPath, savedState);

    const resumed = await reconcileShiftState({
      durableStore: store,
      ckptFile: ckptPath,
      totalCycles: 25,
      targetRepo: process.cwd(),
      fresh: false
    });
    assert.equal(resumed.mode, 'resumed');
    assert.equal(resumed.state.lastPromotedDecisionId, 'promo_abc123');
    assert.equal(resumed.state.circuitBreaker?.state, 'OPEN');
    assert.equal(resumed.state.circuitBreaker?.consecutiveFailures, 3);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Live 2-cycle dress rehearsal of scripts/run-6h-shift.mjs clears stale --fresh state, writes heartbeat + sreBacklog + valid Merkle/chain', () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-6h-dress-'));
  try {
    fs.writeFileSync(path.join(tmpOut, 'omega-episodic-memory.json'), JSON.stringify({ totalHits: 999, entries: {} }), 'utf8');

    const run = spawnSync(process.execPath, ['scripts/run-6h-shift.mjs', '--fresh'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 120000,
      env: {
        ...process.env,
        NIGHTWATCH_OUT_DIR: tmpOut,
        NIGHTWATCH_CYCLES: '2',
        NIGHTWATCH_INTERVAL_MS: '50',
        NIGHTWATCH_SKIP_LIVE_REPAIR: '1',
        NIGHTWATCH_SKIP_HANDOVER: '1'
      }
    });
    assert.equal(run.status, 0, 'Dress rehearsal exited non-zero: ' + (run.stderr || run.stdout));

    const mem = JSON.parse(fs.readFileSync(path.join(tmpOut, 'omega-episodic-memory.json'), 'utf8'));
    assert.ok(mem.totalHits < 100, 'Expected --fresh to wipe stale totalHits=999, got ' + mem.totalHits);

    const hb = JSON.parse(fs.readFileSync(path.join(tmpOut, 'heartbeat.json'), 'utf8'));
    assert.equal(hb.phase, 'COMPLETED');
    assert.equal(hb.completedCycles, 2);

    const ckpt = JSON.parse(fs.readFileSync(path.join(tmpOut, 'checkpoint.json'), 'utf8'));
    assert.equal(ckpt.status, 'COMPLETED');

    const rows = fs.readFileSync(path.join(tmpOut, 'telemetry.jsonl'), 'utf8').trim().split(/\r?\n/).map((l) => JSON.parse(l));
    assert.equal(rows.length, 2);
    if (rows.some((r) => r.ok && r.sonarLive?.ok)) {
      assert.ok(ckpt.lastPromotedDecisionId, 'Expected lastPromotedDecisionId persisted in checkpoint.json');
    } else {
      assert.equal(rows.every((r) => r.ok === false), true, 'Expected fail-closed non-promoted cycles when live Sonar gate is red');
    }
    assert.ok(rows[0].sreBacklog && rows[0].sreBacklog.filesScanned >= 10);
    assert.equal(rows[0].causalSteering.reconciliationBriefInjected, true);
    assert.ok(rows[0].omegaTraject.pcaeChainHeadHash.length >= 16, 'Expected non-empty PCAE chain head hash');

    const chain = verifyTelemetryChain(path.join(tmpOut, 'telemetry.jsonl'));
    assert.equal(chain.status, 'VERIFIED');

    const merkle = JSON.parse(fs.readFileSync(path.join(tmpOut, 'merkle-seal.json'), 'utf8'));
    const mCheck = verifyShiftEvidenceBundle(merkle);
    assert.equal(mCheck.ok, true);
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});
