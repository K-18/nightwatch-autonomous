import fs from 'node:fs';
import path from 'node:path';
import { verifyTelemetryChain } from '../src/omega-crew/state-authority.js';
import { buildShiftEvidenceBundle, verifyShiftEvidenceBundle } from '../src/omega-crew/merkle-proof.js';
import { verifyPromotionLedgerFile } from '../src/omega-crew/omega-promotion-ledger.js';

function readCheckpointSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

const shiftDir = path.resolve('runs', 'shift-6h-proof');
const telemetryPath = path.join(shiftDir, 'telemetry.jsonl');
const ckpt = readCheckpointSafe(path.join(shiftDir, 'checkpoint.json'));
const ledgerPath = path.join(shiftDir, 'omega-promotion-ledger.jsonl');

const chain = verifyTelemetryChain(telemetryPath);
const bundle = buildShiftEvidenceBundle({ shiftDir, repoRoot: process.cwd(), includeSponsorReceipts: true });
const verification = verifyShiftEvidenceBundle(bundle);
const promotionLedger = verifyPromotionLedgerFile(ledgerPath, {
  expectedAnchor: ckpt?.promotionAnchor || null,
  expectedMinEntries: ckpt?.promotionAnchor ? Number(ckpt.promotionAnchor.entries || 0) : 0
});

console.log(JSON.stringify({
  schemaVersion: bundle.schemaVersion,
  shiftDir,
  telemetryChain: chain,
  promotionLedger: {
    exists: promotionLedger.exists,
    ok: promotionLedger.exists ? promotionLedger.ok : true,
    entries: promotionLedger.entries,
    chainValid: promotionLedger.chainValid,
    anchorValid: promotionLedger.anchorValid,
    anchorMode: promotionLedger.anchorMode,
    anchorReason: promotionLedger.anchorReason,
    anchorDigest: promotionLedger.anchor?.anchorDigest || ''
  },
  merkle: {
    ok: verification.ok,
    reason: verification.reason,
    leafCount: bundle.leafCount,
    verifiedProofs: verification.verifiedProofs,
    root: bundle.root
  }
}, null, 2));

const ledgerFailed = promotionLedger.exists && (!promotionLedger.chainValid || !promotionLedger.anchorValid);
if (!verification.ok || chain.status === 'TAMPERED' || ledgerFailed) {
  process.exit(1);
}
