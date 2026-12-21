import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runOmegaOverkillGovernorSuite } from '../src/omega-crew/omega-overkill-governor.js';

const repoRoot = process.cwd();
const sealMode = process.argv.includes('--seal');
const proofPath = path.join(repoRoot, 'docs', 'OMEGA_OVERKILL_GOVERNOR_PROOF.json');
const proofShaPath = path.join(repoRoot, 'docs', 'OMEGA_OVERKILL_GOVERNOR_PROOF.sha256');
const otlpPath = path.join(repoRoot, 'docs', 'OMEGA_OTLP_TRACE.json');
const otlpShaPath = path.join(repoRoot, 'docs', 'OMEGA_OTLP_TRACE.sha256');
const pagesMerkleDst = path.join(repoRoot, 'docs', 'SHIFT_6H_MERKLE_SEAL.json');
const shiftMerkleSrc = path.join(repoRoot, 'runs', 'shift-6h-proof', 'merkle-seal.json');

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

if (sealMode) {
  const report = await runOmegaOverkillGovernorSuite();
  if (!report.allPassed) {
    throw new Error('Omega Overkill Governor failed: ' + JSON.stringify(report));
  }
  const { otlpExport, ...summary } = report;
  const proofJson = JSON.stringify(summary, null, 2) + '\n';
  const otlpJson = JSON.stringify(otlpExport, null, 2) + '\n';

  const proofDigest = sha256Text(proofJson);
  const otlpDigest = sha256Text(otlpJson);

  fs.writeFileSync(proofPath, proofJson, 'utf8');
  fs.writeFileSync(proofShaPath, `${proofDigest}  OMEGA_OVERKILL_GOVERNOR_PROOF.json\n`, 'utf8');
  fs.writeFileSync(otlpPath, otlpJson, 'utf8');
  fs.writeFileSync(otlpShaPath, `${otlpDigest}  OMEGA_OTLP_TRACE.json\n`, 'utf8');

  if (fs.existsSync(shiftMerkleSrc)) {
    const rawSeal = fs.readFileSync(shiftMerkleSrc, 'utf8').replaceAll('\r\n', '\n');
    fs.writeFileSync(pagesMerkleDst, rawSeal, 'utf8');
  }

  console.log(`SEALED: OMEGA_OVERKILL_GOVERNOR_PROOF (${proofDigest.slice(0, 16)}) | OTLP spans=${summary.otlpSummary.otlpSpanCount} (${otlpDigest.slice(0, 16)}) | protocols=${summary.protocolsVerifiedCount}/5`);
} else {
  for (const [f, s, name] of [
    [proofPath, proofShaPath, 'OMEGA_OVERKILL_GOVERNOR_PROOF.json'],
    [otlpPath, otlpShaPath, 'OMEGA_OTLP_TRACE.json']
  ]) {
    if (!fs.existsSync(f) || !fs.existsSync(s)) {
      throw new Error(`Missing sealed artifact: ${name}`);
    }
    const expected = fs.readFileSync(s, 'utf8').trim().split(/\s+/)[0].toLowerCase();
    const actual = sha256File(f);
    if (expected !== actual) {
      throw new Error(`SHA-256 mismatch on ${name}: expected=${expected} actual=${actual}`);
    }
  }
  const live = await runOmegaOverkillGovernorSuite();
  if (!live.allPassed) {
    throw new Error('Live Omega Overkill Governor check failed');
  }
  console.log(`PASS: omega-overkill-governor protocols=${live.protocolsVerifiedCount}/5 abGain=+${live.abGate.scoreGain} otlpSpans=${live.otlpSummary.otlpSpanCount}`);
}
