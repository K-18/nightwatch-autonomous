import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OmegaCrewMemory } from '../src/omega-crew/memory.js';
import { runOrResumeCycleWorkflow, describeNightwatchWorkflowGraph } from '../src/omega-crew/workflow.js';

test('Omega native workflowGraphFingerprint and workflowToMermaid expose the conditional diamond DAG', () => {
  const graph = describeNightwatchWorkflowGraph();
  assert.equal(graph.hasConditionalBranch, true);
  assert.equal(graph.decisionNodeId, 'triage-route-decision');
  assert.match(graph.graphFingerprint, /^[a-f0-9]{64}$/);
  assert.ok(graph.mermaid.includes('triage-route-decision'));
  assert.ok(graph.mermaid.includes('quarantine-guard'));
  assert.ok(graph.mermaid.includes('tirion-fixer'));
});

test('Omega decisionStep routes degraded/OPEN cycles to quarantine-guard and healthy cycles to tirion-fixer with native handoff receipts', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-dag-route-'));
  try {
    const mem = new OmegaCrewMemory(path.join(tmp, 'mem.json'));
    const wfPath = path.join(tmp, 'wf.json');

    let repairInvocations = 0;
    const healthy = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId: 'dag-healthy-1',
      targetRepo: tmp,
      runLiveRepair: true,
      breakerState: 'CLOSED',
      crewMemory: mem,
      workflowStorePath: wfPath,
      adapters: {
        pollLiveSonar: async () => ({ ok: true, gate: 'OK', openIssues: 0, durationMs: 1 }),
        inspectTargetRepo: (d) => ({ ok: true, targetRepo: d, dirtyFiles: 0, durationMs: 1 }),
        runHotspotRadarScan: () => ({ ok: true, hotspotCount: 1, topHotspots: [], topFile: 'src/dashboard.js' }),
        runTirionRepoProfile: () => ({ available: true, ok: true, status: 'ok' }),
        runNodeScript: async (rel) => {
          if (rel.includes('multifile')) repairInvocations += 1;
          return { ok: true, status: 0, durationMs: 1, summary: 'ok' };
        },
        runTirionSecretsGate: () => ({ available: true, ok: true, outcome: 'clean', findingsCount: 0 }),
        runInvariantFuzzGate: () => ({ ok: true, normalizeOk: true, sortOk: true, casesTested: 12 }),
        runShadowCanaryGate: () => ({ ok: true, passed: true, matched: 4, total: 4, mutationDetected: false })
      }
    });

    assert.equal(healthy.status, 'succeeded');
    assert.equal(healthy.takenBranch, 'tirion-fixer');
    assert.equal(repairInvocations, 1);
    assert.ok(healthy.handoffReceiptCount >= 4, 'Expected native Omega HandoffReceipts across every agent boundary');
    assert.equal(healthy.handoff.verifiedHandoff.verified, true);
    assert.match(healthy.graphFingerprint, /^[a-f0-9]{64}$/);

    // Record failure lesson -> verify closed-loop memory recall + quarantine branch when breaker is OPEN
    const lesson = await mem.recordFailureLesson(1, {
      targetFile: 'src/dashboard.js',
      reason: 'simulated-regression',
      anomalies: ['shadow-canary-drift']
    });
    assert.equal(lesson.recorded, true);

    const quarantined = await runOrResumeCycleWorkflow({
      cycle: 2,
      threadId: 'dag-quarantine-2',
      targetRepo: tmp,
      runLiveRepair: true,
      breakerState: 'OPEN',
      crewMemory: mem,
      workflowStorePath: wfPath,
      adapters: {
        pollLiveSonar: async () => ({ ok: true, gate: 'OK', openIssues: 0, durationMs: 1 }),
        inspectTargetRepo: (d) => ({ ok: true, targetRepo: d, dirtyFiles: 0, durationMs: 1 }),
        runHotspotRadarScan: () => ({ ok: true, hotspotCount: 1, topHotspots: [], topFile: 'src/dashboard.js' }),
        runTirionRepoProfile: () => ({ available: true, ok: true, status: 'ok' }),
        runNodeScript: async (rel) => {
          if (rel.includes('multifile')) repairInvocations += 1;
          return { ok: true, status: 0, durationMs: 1, summary: 'ok' };
        },
        runTirionSecretsGate: () => ({ available: true, ok: true, outcome: 'clean', findingsCount: 0 }),
        runInvariantFuzzGate: () => ({ ok: true, normalizeOk: true, sortOk: true, casesTested: 12 }),
        runShadowCanaryGate: () => ({ ok: true, passed: true, matched: 4, total: 4, mutationDetected: false })
      }
    });

    assert.equal(quarantined.status, 'succeeded');
    assert.equal(quarantined.takenBranch, 'quarantine-guard');
    assert.equal(repairInvocations, 1, 'quarantine-guard must physically bypass side-effecting tirion-fixer');
    assert.equal(quarantined.handoff.quarantineBypassedMutation, true);
    assert.equal(quarantined.handoff.priorFailureCount, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Signed docs/ROLLBACK_IMMUNE_PROOF.json matches its SHA-256 seal and proves BEST-tier quarantine + rollback', () => {
  const jsonPath = path.resolve('docs', 'ROLLBACK_IMMUNE_PROOF.json');
  const shaPath = path.resolve('docs', 'ROLLBACK_IMMUNE_PROOF.json.sha256');
  assert.equal(fs.existsSync(jsonPath), true);
  assert.equal(fs.existsSync(shaPath), true);
  const raw = fs.readFileSync(jsonPath, 'utf8');
  const expectedSha = fs.readFileSync(shaPath, 'utf8').trim().split(/\s+/)[0];
  const actualSha = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
  assert.equal(actualSha, expectedSha);
  const doc = JSON.parse(raw);
  assert.equal(doc.phase2BlockedAndRolledBack.takenBranch, 'quarantine-guard');
  assert.equal(doc.phase2BlockedAndRolledBack.rollbackTriggered, true);
  assert.equal(doc.cryptographicSeal.anchorValid, true);
  assert.equal(doc.cryptographicSeal.allDefensesHeld, true);
});
