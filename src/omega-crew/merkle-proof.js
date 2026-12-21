import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MERKLE_SCHEMA_VERSION = 'nightwatch-merkle-v1';

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input ?? ''), 'utf8').digest('hex');
}

export function hashMerkleLeaf(label, content) {
  return sha256Hex('0x00:' + String(label) + ':' + String(content ?? ''));
}

export function hashMerkleNode(leftHash, rightHash) {
  return sha256Hex('0x01:' + String(leftHash) + ':' + String(rightHash));
}

export function buildMerkleTree(leafItems) {
  const normalized = Array.isArray(leafItems)
    ? leafItems.map((item, idx) => ({
        index: idx,
        label: String(item.label || ('leaf-' + idx)),
        hash: item.hash ? String(item.hash) : hashMerkleLeaf(item.label || ('leaf-' + idx), item.content)
      }))
    : [];

  if (normalized.length === 0) {
    const emptyRoot = sha256Hex('0x00:EMPTY_MERKLE_TREE');
    return { schemaVersion: MERKLE_SCHEMA_VERSION, leafCount: 0, root: emptyRoot, leaves: [], levels: [[emptyRoot]] };
  }

  const levels = [normalized.map((l) => l.hash)];
  while (levels.at(-1).length > 1) {
    const prev = levels.at(-1);
    const next = [];
    for (let i = 0; i < prev.length; i += 2) {
      const left = prev[i];
      const right = i + 1 < prev.length ? prev[i + 1] : left;
      next.push(hashMerkleNode(left, right));
    }
    levels.push(next);
  }

  return {
    schemaVersion: MERKLE_SCHEMA_VERSION,
    leafCount: normalized.length,
    root: levels.at(-1)[0],
    leaves: normalized,
    levels
  };
}

export function getMerkleProof(tree, leafIndex) {
  if (!tree || !Array.isArray(tree.levels) || leafIndex < 0 || leafIndex >= tree.leafCount) {
    return null;
  }
  const proof = [];
  let idx = leafIndex;
  for (let level = 0; level < tree.levels.length - 1; level += 1) {
    const row = tree.levels[level];
    const isRight = idx % 2 === 1;
    const siblingIdx = isRight ? idx - 1 : Math.min(idx + 1, row.length - 1);
    proof.push({
      position: isRight ? 'left' : 'right',
      hash: row[siblingIdx]
    });
    idx = Math.floor(idx / 2);
  }
  return proof;
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyMerkleProof(leafHash, proof, expectedRoot) {
  if (typeof leafHash !== 'string' || typeof expectedRoot !== 'string' || !Array.isArray(proof)) {
    return false;
  }
  let current = leafHash;
  for (const step of proof) {
    if (!step || typeof step.hash !== 'string') return false;
    if (step.position === 'left') {
      current = hashMerkleNode(step.hash, current);
    } else if (step.position === 'right') {
      current = hashMerkleNode(current, step.hash);
    } else {
      return false;
    }
  }
  return timingSafeHexEqual(current, expectedRoot);
}

function readExistingUtf8(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, 'utf8');
}

function collectSampleIndices(count) {
  if (count <= 0) return [];
  const raw = [0, Math.floor((count - 1) / 2), count - 1];
  return [...new Set(raw)];
}

export function buildShiftEvidenceBundle({
  shiftDir,
  repoRoot = process.cwd(),
  includeSponsorReceipts = true
}) {
  const leaves = [];
  const resolvedShiftDir = path.resolve(shiftDir);

  const telemetryPath = path.join(resolvedShiftDir, 'telemetry.jsonl');
  const telemetryRaw = readExistingUtf8(telemetryPath);
  if (telemetryRaw) {
    const lines = telemetryRaw.split('\n').map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i += 1) {
      leaves.push({ label: 'telemetry-cycle-' + (i + 1), content: lines[i] });
    }
  }

  const ckptPath = path.join(resolvedShiftDir, 'checkpoint.json');
  const ckptRaw = readExistingUtf8(ckptPath);
  if (ckptRaw) {
    try {
      const parsed = JSON.parse(ckptRaw);
      const stable = {
        shiftId: parsed.shiftId,
        omegaDurableRunId: parsed.omegaDurableRunId,
        status: parsed.status,
        totalCycles: parsed.totalCycles,
        completedCycles: parsed.completedCycles,
        restarts: parsed.restarts
      };
      leaves.push({ label: 'shift-checkpoint-authority', content: JSON.stringify(stable) });
    } catch {
      leaves.push({ label: 'shift-checkpoint-raw', content: ckptRaw });
    }
  }

  const shiftCryptoArtifacts = [
    ['omega-evidence-proof', path.join(resolvedShiftDir, 'omega-evidence-proof.json')],
    ['omega-trajectdb', path.join(resolvedShiftDir, 'omega-trajectdb.jsonl')],
    ['omega-promotion-ledger', path.join(resolvedShiftDir, 'omega-promotion-ledger.jsonl')],
    ['sre-autopatch-receipt', path.join(resolvedShiftDir, 'sre-autopatch-receipt.json')],
    ['omega-eval-replay-receipt', path.join(resolvedShiftDir, 'omega-eval-replay-receipt.json')],
    ['sre-complexity-receipt', path.join(resolvedShiftDir, 'sre-complexity-receipt.json')]
  ];
  for (const [label, artifactPath] of shiftCryptoArtifacts) {
    const raw = readExistingUtf8(artifactPath);
    if (raw && raw.trim().length > 0) {
      leaves.push({ label, content: raw.trim() });
    }
  }

  if (includeSponsorReceipts) {
    const fixedReceipts = [
      ['sponsor-sonarcloud', path.join(repoRoot, 'docs', 'SONARCLOUD_LIVE_PROOF.json')],
      ['sponsor-live-pr', path.join(repoRoot, 'docs', 'LIVE_CODEFIX_PR_PROOF.json')],
      ['sponsor-live-pr-gate-flip', path.join(repoRoot, 'docs', 'LIVE_PR_GATE_FLIP_PROOF.json')]
    ];
    for (const [label, receiptPath] of fixedReceipts) {
      const raw = readExistingUtf8(receiptPath);
      if (raw) {
        leaves.push({ label, content: raw.trim() });
      }
    }
  }

  const tree = buildMerkleTree(leaves);
  const sampleProofs = collectSampleIndices(tree.leafCount).map((idx) => ({
    index: idx,
    label: tree.leaves[idx].label,
    leafHash: tree.leaves[idx].hash,
    proof: getMerkleProof(tree, idx)
  }));

  return {
    schemaVersion: MERKLE_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    leafCount: tree.leafCount,
    root: tree.root,
    leaves: tree.leaves,
    sampleProofs
  };
}

export function verifyShiftEvidenceBundle(bundle) {
  if (!bundle || typeof bundle.root !== 'string' || !Array.isArray(bundle.leaves)) {
    return { ok: false, reason: 'MALFORMED_BUNDLE', verifiedProofs: 0 };
  }
  const rebuilt = buildMerkleTree(bundle.leaves.map((l) => ({ label: l.label, hash: l.hash })));
  if (!timingSafeHexEqual(rebuilt.root, bundle.root)) {
    return { ok: false, reason: 'ROOT_MISMATCH', verifiedProofs: 0 };
  }
  const samples = Array.isArray(bundle.sampleProofs) ? bundle.sampleProofs : [];
  let verifiedProofs = 0;
  for (const sample of samples) {
    const valid = verifyMerkleProof(sample.leafHash, sample.proof, bundle.root);
    if (!valid) {
      return { ok: false, reason: 'PROOF_FAILED:' + sample.label, verifiedProofs };
    }
    verifiedProofs += 1;
  }
  return { ok: true, reason: 'VERIFIED', leafCount: bundle.leafCount, verifiedProofs, root: bundle.root };
}
