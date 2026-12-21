import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireFileLock, releaseFileLock } from '../file-lock.js';
import { evaluateBlastRadius } from '../shift-guard.js';
import { buildMerkleTree, getMerkleProof, verifyMerkleProof } from './merkle-proof.js';
import { DEFAULT_REPO_POLICY, evaluatePolicyGuardrails } from './repo-policy.js';
import { runSevenLayerTamperLab } from './tamper-lab.js';

function runStaleLockFault(tmpDir) {
  const lockDir = path.join(tmpDir, 'locks');
  fs.mkdirSync(lockDir, { recursive: true });
  const targetFile = 'src/shift-guard.js';
  const hash = crypto.createHash('sha256').update(targetFile).digest('hex').slice(0, 12);
  const lockPath = path.join(lockDir, `.nw-file-${hash}.lock`);
  const stale = JSON.stringify({
    pid: 999999,
    owner: 'dead-worker',
    targetFile,
    createdAt: Date.now() - 5000,
    ttlMs: 300000
  });
  fs.writeFileSync(lockPath, stale, 'utf8');
  const res = acquireFileLock(lockDir, targetFile, 'chaos-recovery');
  const ok = Boolean(res?.ok);
  if (ok) releaseFileLock(lockDir, targetFile);
  return {
    id: 'fault-1-dead-pid-lock',
    fault: 'Stale dead-PID .nw-file lock left behind after hard crash',
    ok,
    outcome: ok
      ? 'Dead PID detected, stale lock evicted, fresh lock acquired cleanly'
      : `Failed to recover stale lock (${res?.reason || 'unknown'})`
  };
}

function runProtectedPolicyFault() {
  const res = evaluatePolicyGuardrails({
    policy: DEFAULT_REPO_POLICY,
    targetFile: '.github/workflows/nightwatch-ci.yml',
    diffLines: 420
  });
  const ok = res.allowed === false && Array.isArray(res.blockers) && res.blockers.length >= 2;
  return {
    id: 'fault-2-policy-breach',
    fault: 'Simultaneous protected CI workflow edit + diff-budget overrun',
    ok,
    outcome: ok ? `Fail-closed with ${res.blockers.length} policy blockers` : 'Policy guardrail missed breach'
  };
}

function runTraversalAndNanFault() {
  const res = evaluateBlastRadius([
    { file: 'src/../.github/workflows/nightwatch-ci.yml', linesChanged: 5 },
    { file: 'src/a.js', linesChanged: Number.NaN }
  ]);
  const ok = res.allowed === false && res.violations.length >= 2;
  return {
    id: 'fault-3-traversal-nan-bypass',
    fault: 'Path-traversal + NaN linesChanged blast-radius bypass',
    ok,
    outcome: ok ? `Blocked with ${res.violations.length} security violations` : 'Bypass was not caught'
  };
}

function runMerkleForgeryFault() {
  const leaves = [
    { label: 'cycle-1.json', hash: 'a'.repeat(64) },
    { label: 'cycle-2.json', hash: 'b'.repeat(64) },
    { label: 'cycle-3.json', hash: 'c'.repeat(64) }
  ];
  const tree = buildMerkleTree(leaves);
  const proof = getMerkleProof(tree, 0);
  const validBefore = verifyMerkleProof(tree.leaves[0].hash, proof, tree.root);
  const forgedHash = 'f' + 'a'.repeat(63);
  const rejectedAfter = !verifyMerkleProof(forgedHash, proof, tree.root);
  const ok = validBefore && rejectedAfter;
  return {
    id: 'fault-4-merkle-1bit-forgery',
    fault: '1-hex-char tamper on Cycle #1 Merkle leaf',
    ok,
    outcome: ok ? 'Authentic leaf verified, 1-char forged leaf shattered root proof' : 'Merkle verifier failed'
  };
}

function runSevenLayerFault(repoRoot) {
  const shiftDir = path.join(repoRoot, 'runs', 'shift-6h-proof');
  const lab = runSevenLayerTamperLab({ shiftDir, repoRoot });
  const ok = Boolean(lab?.allDefensesHeld || lab?.ok);
  const total = lab?.totalCount ?? (Array.isArray(lab?.results) ? lab.results.length : 7);
  const passed = lab?.passedCount ?? (ok ? total : 0);
  return {
    id: 'fault-5-seven-layer-tamper-lab',
    fault: '7-layer full stack integrity assault (ledger truncation, DAG drift, HMAC, chain)',
    ok,
    outcome: ok ? `${passed}/${total} tamper vectors caught in-memory` : 'Tamper lab reported failure'
  };
}

export async function runFiveFaultChaosMatrix(repoRoot = process.cwd()) {
  const started = Date.now();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-chaos-matrix-'));
  try {
    const faults = [
      runStaleLockFault(tmpDir),
      runProtectedPolicyFault(),
      runTraversalAndNanFault(),
      runMerkleForgeryFault(),
      runSevenLayerFault(repoRoot)
    ];
    const passedCount = faults.filter((f) => f.ok).length;
    return {
      schemaVersion: 'nightwatch-chaos-matrix-v1',
      capturedAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      totalFaults: faults.length,
      passedFaults: passedCount,
      ok: passedCount === faults.length,
      faults
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}