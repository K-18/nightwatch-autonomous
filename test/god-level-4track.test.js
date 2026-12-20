import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FileWorkflowRunStore } from '@future-agi/omega-core';
import { runSevenLayerTamperLab } from '../src/omega-crew/tamper-lab.js';
import { runLiveAdversarialSimulation } from '../src/omega-crew/adversarial-sim.js';
import { buildOmegaVerifiedEnvelope, buildOmegaReconciliationBrief } from '../src/omega-crew/handoff-receipts.js';
import { runOrResumeCycleWorkflow } from '../src/omega-crew/workflow.js';
import { OmegaCrewMemory } from '../src/omega-crew/memory.js';

function fastAdapters() {
  return {
    pollLiveSonar: async () => ({ ok: true, gate: 'OK', openIssues: 0, durationMs: 1 }),
    inspectTargetRepo: (d) => ({ ok: true, targetRepo: d, dirtyFiles: 0, durationMs: 1 }),
    runHotspotRadarScan: () => ({ ok: true, hotspotCount: 1, topHotspots: [], topFile: 'src/dashboard.js' }),
    runTirionRepoProfile: () => ({ available: true, ok: true, status: 'ok' }),
    runNodeScript: async () => ({ ok: true, status: 0, durationMs: 1, summary: 'ok' }),
    runTirionSecretsGate: () => ({ available: true, ok: true, outcome: 'clean', findingsCount: 0 }),
    runInvariantFuzzGate: () => ({ ok: true, normalizeOk: true, sortOk: true, casesTested: 12 }),
    runShadowCanaryGate: () => ({ ok: true, passed: true, matched: 4, total: 4, mutationDetected: false })
  };
}

test('7-Layer Tamper Lab catches Attack #7 (Omega WorkflowGraphChangedError DAG topology drift)', () => {
  const rep = runSevenLayerTamperLab({ shiftDir: 'runs/shift-6h-proof', repoRoot: process.cwd() });
  assert.equal(rep.caughtCount, 7);
  assert.equal(rep.totalAttacks, 7);
  assert.equal(rep.allDefensesHeld, true);
  const dagAttack = rep.attacks.find((a) => a.layer === 'omega-dag-topology-fingerprint');
  assert.ok(dagAttack?.caught, 'Expected DAG topology drift attack to be caught');
  assert.match(String(dagAttack.proof), /workflow_graph_changed/);
});

test('Native Omega buildReconciliationPrompt produces actionable reconciliation brief from refuted handoff', () => {
  const refuted = buildOmegaVerifiedEnvelope({
    verified: false,
    summary: 'SonarCloud gate ERROR on src/shift-metrics.js',
    blockers: ['S3923 identical branch', 'tirion-secrets-leaked']
  });
  const prompt = buildOmegaReconciliationBrief(refuted, 'Tirion repair of src/shift-metrics.js');
  assert.equal(typeof prompt, 'string');
  assert.ok(prompt.length > 30);
});

test('Live Adversarial Closed-Loop Simulator routes through quarantine-guard, rolls back, compiles TrajectDB eval, and seals anchor', async () => {
  const sim = await runLiveAdversarialSimulation({ repoRoot: process.cwd() });
  assert.equal(sim.ok, true);
  assert.equal(sim.workflowGraph.takenBranch, 'quarantine-guard');
  assert.equal(sim.workflowGraph.quarantineBypassedMutation, true);
  assert.equal(sim.promotion.rollbackTriggered, true);
  assert.equal(sim.promotion.anchorValid, true);
  assert.equal(sim.traject.evalCompiled, true);
  assert.equal(sim.tamperLab.caughtCount, 7);
  assert.ok(sim.handoffReceipts.length >= 4);
  assert.ok(sim.reconciliationPrompt.length > 30);
});

test('Resuming an Omega checkpoint with a drifted workflowGraphFingerprint throws WorkflowGraphChangedError', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-dag-drift-'));
  try {
    const wfStore = path.join(tmp, 'wf.json');
    const mem = new OmegaCrewMemory(path.join(tmp, 'mem.json'));
    const adapters = fastAdapters();

    // Create a genuine persisted Omega checkpoint first
    const first = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId: 'drift-t1',
      targetRepo: tmp,
      runLiveRepair: false,
      crewMemory: mem,
      workflowStorePath: wfStore,
      adapters
    });
    assert.equal(first.status, 'succeeded');

    // Simulate interrupted checkpoint with a drifted DAG topology fingerprint
    const store = new FileWorkflowRunStore(wfStore);
    const runs = await store.listByThread('drift-t1');
    assert.ok(runs.length >= 1, 'Expected persisted run in FileWorkflowRunStore');
    const rec = runs[0];
    await store.save({
      ...rec,
      status: 'failed',
      run: { ...rec.run, status: 'failed' },
      metadata: { ...(rec.metadata || {}), threadId: 'drift-t1', graphFingerprint: '0'.repeat(64) }
    });

    await assert.rejects(
      () => runOrResumeCycleWorkflow({
        cycle: 1,
        threadId: 'drift-t1',
        targetRepo: tmp,
        runLiveRepair: false,
        crewMemory: mem,
        workflowStorePath: wfStore,
        adapters
      }),
      (err) => err?.code === 'workflow_graph_changed'
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
