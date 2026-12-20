import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDashboardServer } from '../src/dashboard.js';
import { runSevenLayerTamperLab } from '../src/omega-crew/tamper-lab.js';
import { runLiveAdversarialSimulation } from '../src/omega-crew/adversarial-sim.js';
import { buildOmegaVerifiedEnvelope, buildOmegaReconciliationBrief } from '../src/omega-crew/handoff-receipts.js';
import { runOrResumeCycleWorkflow } from '../src/omega-crew/workflow.js';
import { OmegaCrewMemory } from '../src/omega-crew/memory.js';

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
    const fakeStore = {
      runs: [{
        id: 'run-drifted-1',
        status: 'failed',
        createdAt: new Date().toISOString(),
        metadata: { threadId: 'drift-t1', graphFingerprint: '0'.repeat(64) },
        run: {
          id: 'run-drifted-1',
          status: 'failed',
          steps: [],
          checkpoints: [{ id: 'ckpt-1', stepIndex: 1, state: {} }]
        }
      }]
    };
    fs.writeFileSync(wfStore, JSON.stringify(fakeStore, null, 2), 'utf8');
    await assert.rejects(
      () => runOrResumeCycleWorkflow({
        cycle: 1,
        threadId: 'drift-t1',
        targetRepo: tmp,
        runLiveRepair: false,
        crewMemory: mem,
        workflowStorePath: wfStore
      }),
      (err) => err?.code === 'workflow_graph_changed'
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Live HTTP server serves standalone /morning broadsheet and executes POST /api/omega/simulate-adversarial', async () => {
  const server = createDashboardServer(0);
  await new Promise((r) => server.once('listening', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const morningRes = await fetch(`${baseUrl}/morning`);
    assert.equal(morningRes.status, 200);
    const html = await morningRes.text();
    assert.ok(html.includes('The NightWatch Daily'));
    assert.ok(html.includes('Simulate Adversarial Attack'));

    const simRes = await fetch(`${baseUrl}/api/omega/simulate-adversarial`, { method: 'POST' });
    assert.equal(simRes.status, 200);
    const sim = await simRes.json();
    assert.equal(sim.workflowGraph.takenBranch, 'quarantine-guard');
    assert.equal(sim.tamperLab.caughtCount, 7);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
