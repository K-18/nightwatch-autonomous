import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildMerkleTree,
  getMerkleProof,
  verifyMerkleProof,
  buildShiftEvidenceBundle,
  verifyShiftEvidenceBundle,
  hashMerkleLeaf
} from '../src/omega-crew/merkle-proof.js';
import { ShiftCircuitBreaker } from '../src/omega-crew/circuit-breaker.js';
import { collectRuntimeHealth, pruneOrphanWorktrees } from '../src/omega-crew/worktree-hygiene.js';
import { appendTelemetryIdempotent } from '../src/omega-crew/state-authority.js';

test('Binary SHA-256 Merkle tree verifies O(log N) inclusion proofs for odd/even sets and rejects 1-byte tampering', () => {
  const leaves = Array.from({ length: 25 }, (_, i) => ({
    label: 'cycle-' + (i + 1),
    content: JSON.stringify({ cycle: i + 1, ok: true, gate: 'OK' })
  }));
  const tree = buildMerkleTree(leaves);
  assert.equal(tree.leafCount, 25);
  assert.equal(tree.root.length, 64);

  for (const idx of [0, 12, 24]) {
    const proof = getMerkleProof(tree, idx);
    assert.ok(Array.isArray(proof) && proof.length === 5, 'Expected ceil(log2(25)) = 5 sibling hashes');
    assert.equal(verifyMerkleProof(tree.leaves[idx].hash, proof, tree.root), true);
  }

  const tamperedLeaf = hashMerkleLeaf('cycle-13', JSON.stringify({ cycle: 13, ok: false, gate: 'ERROR' }));
  const proof13 = getMerkleProof(tree, 12);
  assert.equal(verifyMerkleProof(tamperedLeaf, proof13, tree.root), false);
});

test('Crash-persistent 3-state ShiftCircuitBreaker trips OPEN, survives JSON reload, degrades read-only, and auto-heals', () => {
  const t0 = 1_700_000_000_000;
  const cb = new ShiftCircuitBreaker({ failureThreshold: 3, cooldownMs: 60_000 });
  assert.equal(cb.evaluate(t0).allowLiveRepair, true);

  cb.recordFailure('sonar-offline-1', t0 + 1000);
  cb.recordFailure('sonar-offline-2', t0 + 2000);
  assert.equal(cb.state, 'CLOSED');

  cb.recordFailure('sonar-offline-3', t0 + 3000);
  assert.equal(cb.state, 'OPEN');

  // Simulate OS SIGKILL + checkpoint hydration into a brand-new process instance.
  const persisted = JSON.parse(JSON.stringify(cb.toJSON()));
  const restored = ShiftCircuitBreaker.fromJSON(persisted);
  const duringCooldown = restored.evaluate(t0 + 10_000);
  assert.equal(duringCooldown.state, 'OPEN');
  assert.equal(duringCooldown.allowLiveRepair, false);
  assert.equal(duringCooldown.degradedReadOnly, true);

  const afterCooldown = restored.evaluate(t0 + 65_000);
  assert.equal(afterCooldown.state, 'HALF_OPEN');
  assert.equal(afterCooldown.allowLiveRepair, true);

  restored.recordSuccess(t0 + 66_000);
  assert.equal(restored.state, 'CLOSED');
  assert.equal(restored.totalRecoveries, 1);
});

test('Shift evidence bundle seals telemetry + checkpoint into verifiable Merkle root and detects tampering', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-merkle-bundle-'));
  try {
    const telemetryPath = path.join(tmp, 'telemetry.jsonl');
    appendTelemetryIdempotent(telemetryPath, { cycle: 1, ok: true });
    appendTelemetryIdempotent(telemetryPath, { cycle: 2, ok: true });
    fs.writeFileSync(path.join(tmp, 'checkpoint.json'), JSON.stringify({
      shiftId: 'shift-merkle-test',
      omegaDurableRunId: 'run-123',
      status: 'COMPLETED',
      totalCycles: 2,
      completedCycles: [1, 2],
      restarts: 1
    }), 'utf8');

    const bundle = buildShiftEvidenceBundle({ shiftDir: tmp, includeSponsorReceipts: false });
    assert.equal(bundle.leafCount, 3);
    const verified = verifyShiftEvidenceBundle(bundle);
    assert.equal(verified.ok, true);
    assert.equal(verified.verifiedProofs, 3);

    const tamperedBundle = structuredClone(bundle);
    tamperedBundle.leaves[0].hash = hashMerkleLeaf('forged', 'tampered');
    const bad = verifyShiftEvidenceBundle(tamperedBundle);
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'ROOT_MISMATCH');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Runtime health & worktree hygiene probe reports real Node metrics and degrades safely outside git repos', () => {
  const repoHealth = collectRuntimeHealth(process.cwd());
  assert.ok(repoHealth.rssMb > 0);
  assert.ok(repoHealth.heapUsedMb > 0);
  assert.ok(repoHealth.activeWorktrees >= 1);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-nongit-health-'));
  try {
    const nonGit = pruneOrphanWorktrees(tmp);
    assert.equal(nonGit.ok, false);
    assert.equal(nonGit.prunedCount, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
