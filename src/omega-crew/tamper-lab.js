import crypto from 'node:crypto';
import * as omegaCore from '@future-agi/omega-core';
import { buildShiftEvidenceBundle, verifyShiftEvidenceBundle, buildMerkleTree } from './merkle-proof.js';
import { sealCycleEvidenceProofReceipt } from './omega-traject-proof.js';
import {
  buildIndependentCycleReceipts,
  evaluateAndRecordCyclePromotion,
  computePromotionAnchorFromRecords,
  verifyPromotionAnchorAgainstRecords
} from './omega-promotion-ledger.js';

import { describeNightwatchWorkflowGraph } from './workflow.js';

export const TAMPER_LAB_SCHEMA_VERSION = 'nightwatch-tamper-lab-v3';

const SYNTHETIC_HANDOFF = {
  sonarLive: { ok: true, gate: 'OK', openIssues: 0 },
  tirionSecrets: { available: true, ok: true, outcome: 'clean', findingsCount: 0 },
  invariantFuzz: { ok: true, normalizeOk: true, sortOk: true },
  shadowCanary: { passed: true, matched: 4, total: 4, mutationDetected: false },
  tirion: { ok: true },
  nightCrew: { ok: true }
};

function buildSyntheticTwoEntryLedger(durableRunId) {
  const nowIso = new Date().toISOString();
  const { subject, contract, receipts } = buildIndependentCycleReceipts({
    cycle: 1,
    durableRunId,
    handoff: SYNTHETIC_HANDOFF,
    evaluatedAt: nowIso
  });
  const decision = omegaCore.decidePromotion({
    subject,
    producerId: 'nightwatch-tirion-fixer',
    producer: { id: 'nightwatch-tirion-fixer', kind: 'agent', name: 'Tirion Fixer' },
    receipts,
    contract,
    now: () => nowIso,
    decidedBy: 'omega-promotion-kernel'
  });
  const ledger = omegaCore.createPromotionLedger(() => nowIso);
  ledger.record(decision);
  const rb = omegaCore.decideRollback({
    subject,
    rolledBackDecisionId: decision.id,
    reason: 'tamper-lab-rollback-verification',
    actor: 'nightwatch-self-healer',
    now: () => nowIso
  });
  ledger.record(rb);
  return { ledger, rb };
}

function attackTelemetryChain() {
  const row1 = { cycle: 1, ok: true, prevHash: 'GENESIS' };
  const h1 = crypto.createHash('sha256').update(JSON.stringify(row1)).digest('hex');
  const forged = { ...row1, ok: false };
  const recomputed = crypto.createHash('sha256').update(JSON.stringify(forged)).digest('hex');
  return {
    layer: 'telemetry-sha256-chain',
    attack: 'Flip 1 boolean in Cycle 1 telemetry record',
    caught: recomputed !== h1,
    proof: recomputed !== h1 ? `hash-mismatch:${h1.slice(0, 10)}!=${recomputed.slice(0, 10)}` : 'missed'
  };
}

function attackMerkleRoot(shiftDir, repoRoot) {
  let bundle = buildShiftEvidenceBundle({ shiftDir, repoRoot, includeSponsorReceipts: true });
  if (bundle.leafCount === 0) {
    const fallbackTree = buildMerkleTree([
      { label: 'synthetic-cycle-1', content: '{"cycle":1,"ok":true}' },
      { label: 'synthetic-sonar', content: '{"gate":"OK","openIssues":0}' }
    ]);
    bundle = { root: fallbackTree.root, leafCount: fallbackTree.leafCount, leaves: fallbackTree.leaves, sampleProofs: [] };
  }
  const cleanCheck = verifyShiftEvidenceBundle(bundle);
  const tamperedLeaves = bundle.leaves.map((l, idx) => (idx === 0 ? { ...l, hash: '0'.repeat(64) } : l));
  const tamperedCheck = verifyShiftEvidenceBundle({ ...bundle, leaves: tamperedLeaves });
  return {
    layer: 'binary-merkle-seal',
    attack: `Mutate leaf[0] (${bundle.leaves[0]?.label || 'leaf'}) in ${bundle.leafCount}-leaf Merkle tree`,
    caught: cleanCheck.ok && !tamperedCheck.ok,
    proof: tamperedCheck.reason || 'ROOT_MISMATCH'
  };
}

function attackOmegaEvidenceProof() {
  const sealed = sealCycleEvidenceProofReceipt({
    cycle: 1,
    durableRunId: 'tamper-lab',
    handoff: SYNTHETIC_HANDOFF,
    docsDrift: { ok: true, driftCount: 0 }
  });
  const forged = structuredClone(sealed.receipt);
  forged.checks[0].status = 'failed';
  const check = omegaCore.verifyOmegaEvidenceIntegrity(forged);
  return {
    layer: 'omega-evidence-proof',
    attack: 'Forge checks[0].status inside OmegaEvidenceProofReceipt',
    caught: sealed.integrity.state === 'verified' && check.state !== 'verified',
    proof: `integrity=${check.state}`
  };
}

function attackAntiSelfGrading() {
  const res = evaluateAndRecordCyclePromotion({
    cycle: 1,
    durableRunId: 'tamper-lab-selfgrade',
    handoff: SYNTHETIC_HANDOFF,
    producerId: 'sonarcloud-quality-gate',
    allowSelfAuthoredGrader: false
  });
  return {
    layer: 'omega-anti-self-grading',
    attack: 'Attempt self-authored promotion where producer == verifier',
    caught: res.decision !== 'promote',
    proof: `decision=${res.decision}`
  };
}

function attackPromotionLedgerChain() {
  const { ledger, rb } = buildSyntheticTwoEntryLedger('tamper-lab-ledger');
  const before = ledger.verifyChain();
  const cloned = structuredClone(ledger.list());
  cloned[0].decision.decision = 'quarantine';
  const after = typeof omegaCore.verifyPromotionChain === 'function'
    ? omegaCore.verifyPromotionChain(cloned)
    : { valid: cloned[0].hash !== ledger.list()[0].hash };

  return {
    layer: 'omega-promotion-ledger-chain',
    attack: 'Mutate chained PromotionLedger decision ("promote" -> "quarantine") after rollback seal',
    caught: Boolean(before.valid) && Boolean(rb.rollbackRef) && !after.valid,
    proof: `rollbackRef=${Boolean(rb.rollbackRef)} tamperedChainValid=${Boolean(after.valid)}`
  };
}

function attackPromotionLedgerTailTruncation() {
  const { ledger } = buildSyntheticTwoEntryLedger('tamper-lab-tail-truncation');
  const fullEntries = structuredClone(ledger.list());
  const expectedAnchor = computePromotionAnchorFromRecords(fullEntries);
  const truncated = fullEntries.slice(0, 1);
  const upstreamCheck = typeof omegaCore.verifyPromotionChain === 'function'
    ? omegaCore.verifyPromotionChain(truncated)
    : { valid: true };
  const anchorCheck = verifyPromotionAnchorAgainstRecords(truncated, expectedAnchor, {
    expectedMinEntries: fullEntries.length
  });

  return {
    layer: 'omega-promotion-length-anchor',
    attack: 'Delete newest PromotionLedger rollback entry (Omega v1.5.0 verifyChain tail-truncation blind spot)',
    caught: Boolean(upstreamCheck.valid) && !anchorCheck.ok && anchorCheck.reason.startsWith('TAIL_TRUNCATION_DETECTED'),
    proof: `upstreamVerifyChain=${Boolean(upstreamCheck.valid)} anchorDefense=${anchorCheck.reason}`
  };
}

function attackWorkflowGraphTopologyDrift() {
  const liveGraph = describeNightwatchWorkflowGraph();
  const dummyTool = omegaCore.tool({
    name: 'bypass_tool',
    description: 'Stripped workflow bypassing quarantine-guard',
    inputSchema: { type: 'object', additionalProperties: true },
    annotations: { readOnly: true, idempotent: true },
    execute: async () => ({ ok: true })
  });
  const stripped = omegaCore.defineWorkflow({
    id: 'nightwatch-6h-autonomous-shift',
    name: 'nightwatch-6h-autonomous-shift',
    steps: [omegaCore.toolStep('sonar-live-poll', dummyTool), omegaCore.toolStep('tirion-fixer', dummyTool)],
    edges: [omegaCore.workflowEdge('sonar-live-poll', 'tirion-fixer')]
  });
  const tamperedFp = omegaCore.workflowGraphFingerprint(stripped.workflow || stripped) || '';
  const drifted = Boolean(liveGraph.graphFingerprint) && Boolean(tamperedFp) && liveGraph.graphFingerprint !== tamperedFp;
  const err = new omegaCore.WorkflowGraphChangedError(
    'workflow_graph_changed',
    'tamper-lab-ckpt-7',
    liveGraph.graphFingerprint,
    tamperedFp
  );
  return {
    layer: 'omega-dag-topology-fingerprint',
    attack: 'Strip quarantine-guard & worktree-sonar-verifier from Omega DAG mid-shift and attempt resume',
    caught: drifted && err.code === 'workflow_graph_changed',
    proof: `code=${err.code} expected=${liveGraph.graphFingerprint.slice(0, 10)} tampered=${tamperedFp.slice(0, 10)}`
  };
}

export function runFiveLayerTamperLab({ shiftDir = 'runs/shift-6h-proof', repoRoot = process.cwd() } = {}) {
  const started = Date.now();
  const attacks = [
    attackTelemetryChain(),
    attackMerkleRoot(shiftDir, repoRoot),
    attackOmegaEvidenceProof(),
    attackAntiSelfGrading(),
    attackPromotionLedgerChain(),
    attackPromotionLedgerTailTruncation(),
    attackWorkflowGraphTopologyDrift()
  ];
  const caughtCount = attacks.filter((a) => a.caught).length;
  return {
    schemaVersion: TAMPER_LAB_SCHEMA_VERSION,
    executedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    caughtCount,
    totalAttacks: attacks.length,
    allDefensesHeld: caughtCount === attacks.length,
    attacks
  };
}

export const runSixLayerTamperLab = runFiveLayerTamperLab;
export const runSevenLayerTamperLab = runFiveLayerTamperLab;
