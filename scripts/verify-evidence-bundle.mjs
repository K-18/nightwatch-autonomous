import path from 'node:path';
import { verifyTelemetryChain } from '../src/omega-crew/state-authority.js';
import { buildShiftEvidenceBundle, verifyShiftEvidenceBundle } from '../src/omega-crew/merkle-proof.js';

const shiftDir = path.resolve('runs', 'shift-6h-proof');
const telemetryPath = path.join(shiftDir, 'telemetry.jsonl');
const chain = verifyTelemetryChain(telemetryPath);
const bundle = buildShiftEvidenceBundle({ shiftDir, repoRoot: process.cwd(), includeSponsorReceipts: true });
const verification = verifyShiftEvidenceBundle(bundle);

console.log(JSON.stringify({
  schemaVersion: bundle.schemaVersion,
  shiftDir,
  telemetryChain: chain,
  merkle: {
    ok: verification.ok,
    reason: verification.reason,
    leafCount: bundle.leafCount,
    verifiedProofs: verification.verifiedProofs,
    root: bundle.root
  }
}, null, 2));

if (!verification.ok || chain.status === 'TAMPERED') {
  process.exit(1);
}
