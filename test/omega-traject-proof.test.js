import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyOmegaEvidenceIntegrity } from '@future-agi/omega-core';
import {
  recordAndVerifyCycleTrajectory,
  runCompiledCycleEvalOffline,
  sealCycleEvidenceProofReceipt
} from '../src/omega-crew/omega-traject-proof.js';

const HEALTHY_HANDOFF = {
  sonarLive: { ok: true, gate: 'OK', openIssues: 0, durationMs: 120 },
  targetAudit: { dirtyFiles: 0 },
  hotspotRadar: { ok: true, hotspotCount: 5, topFile: 'src/wal.js' },
  memStats: { hits: 2, novel: 0, uniqueSignals: 2 },
  liveRepairExecuted: false,
  liveRepair: { ok: true, durationMs: 0, summary: 'scheduled-skip' },
  nightCrew: { ok: true, durationMs: 300 },
  tirion: { ok: true, durationMs: 250 },
  tirionSecrets: { available: true, ok: true, outcome: 'clean', findingsCount: 0 },
  invariantFuzz: { ok: true, normalizeOk: true, sortOk: true }
};

test('Omega v1.5.0 TrajectDB records 5-agent PCAE chain, persists JSONL, and runs compiled eval offline', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-traject-'));
  const persistPath = path.join(tmp, 'omega-trajectdb.jsonl');
  try {
    const res = await recordAndVerifyCycleTrajectory({
      persistPath,
      runId: 'durable-test-1',
      cycle: 1,
      handoff: HEALTHY_HANDOFF,
      anomalies: [],
      alwaysCompileEval: true
    });
    assert.equal(res.stepCount, 5);
    assert.equal(res.integrityValid, true);
    assert.equal(res.status, 'completed');
    assert.equal(res.evalCompiled, true);
    assert.ok(fs.existsSync(persistPath), 'Expected TrajectDB JSONL persisted on disk');

    const replay = await runCompiledCycleEvalOffline(res.evalCase);
    assert.equal(Boolean(replay?.passed ?? replay?.ok), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Omega v1.5.0 TrajectDB auto-compiles regression eval when any agent gate degrades', async () => {
  const degradedHandoff = {
    ...HEALTHY_HANDOFF,
    tirionSecrets: { available: true, ok: false, outcome: 'findings', findingsCount: 1 }
  };
  const res = await recordAndVerifyCycleTrajectory({
    runId: 'durable-test-degraded',
    cycle: 2,
    handoff: degradedHandoff,
    anomalies: ['tirion-secrets-findings']
  });
  assert.equal(res.status, 'failed');
  assert.equal(res.integrityValid, true);
  assert.equal(res.evalCompiled, true);
});

test('Omega v1.5.0 EvidenceProofReceipt seals 5 independent checks and detects 1-byte tampering', () => {
  const sealed = sealCycleEvidenceProofReceipt({
    cycle: 1,
    durableRunId: 'durable-proof-1',
    handoff: HEALTHY_HANDOFF,
    docsDrift: { ok: true, driftCount: 0 }
  });
  assert.equal(sealed.status, 'passed');
  assert.equal(sealed.passedChecks, 5);
  assert.equal(sealed.integrity.state, 'verified');

  const tampered = structuredClone(sealed.receipt);
  tampered.metrics.sonarOpenIssues = 99;
  const tamperedCheck = verifyOmegaEvidenceIntegrity(tampered);
  assert.equal(tamperedCheck.state, 'mismatch');
});
