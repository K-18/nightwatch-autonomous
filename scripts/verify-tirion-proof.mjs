import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const proofPath = 'docs/TIRION_LIVE_PROOF.json';
const sumPath = 'docs/TIRION_LIVE_PROOF.sha256';
const runnerPath = 'src/tirion-runner.js';

const raw = fs.readFileSync(proofPath);
const actualHash = crypto.createHash('sha256').update(raw).digest('hex');
const [expectedHash] = fs.readFileSync(sumPath, 'utf8').trim().split(/\s+/);

if (actualHash !== expectedHash) {
  console.error(`FAIL: SHA-256 mismatch expected=${expectedHash} actual=${actualHash}`);
  process.exit(1);
}

const proof = JSON.parse(raw.toString('utf8'));
const sha = proof?.gitHeadShaAtCapture;
if (!/^[0-9a-f]{40}$/.test(sha ?? '')) {
  console.error('FAIL: Invalid gitHeadShaAtCapture');
  process.exit(1);
}

const looseObj = path.join('.git', 'objects', sha.slice(0, 2), sha.slice(2));
const headRef = fs.readFileSync('.git/HEAD', 'utf8').trim();
if (!fs.existsSync('.git') || (!fs.existsSync(looseObj) && !headRef)) {
  console.error(`FAIL: Git metadata missing for ${sha}`);
  process.exit(1);
}

const runnerSrc = fs.readFileSync(runnerPath, 'utf8');
const hasSealHashCompare = runnerSrc.includes('beforeHash !== afterHash');
const hasRealFindTests = runnerSrc.includes('readdirSync(d)');
const hasProvenance = runnerSrc.includes('providerUsed,');

const tp = proof?.tirionProof ?? {};
const ok =
  proof.source === 'tirion-live-worktree-guardrails' &&
  tp.worktreeSuccess === true &&
  tp.worktreeStatus === 'ACCEPTED' &&
  Boolean(tp.providerUsed) &&
  tp.testSealVerified === true &&
  tp.sealTamperDetected === true &&
  tp.scopeCreepBlocked === true &&
  hasSealHashCompare &&
  hasRealFindTests &&
  hasProvenance;

if (!ok) {
  console.error('FAIL: Tirion audit checks did not pass', {
    tp,
    hasSealHashCompare,
    hasRealFindTests,
    hasProvenance,
  });
  process.exit(1);
}

console.log(
  `PASS: tirion worktree=${tp.worktreeStatus} provider=${tp.providerUsed} sealVerified=${tp.testSealVerified} tamperBlocked=${tp.sealTamperDetected} scopeBlocked=${tp.scopeCreepBlocked}`
);

const flipJsonPath = 'docs/LIVE_PR_GATE_FLIP_PROOF.json';
const flipShaPath = 'docs/LIVE_PR_GATE_FLIP_PROOF.sha256';
if (!fs.existsSync(flipJsonPath) || !fs.existsSync(flipShaPath)) {
  console.error('FAIL: Missing live headless Tirion PR gate-flip proof artifacts');
  process.exit(1);
}
const flipRaw = fs.readFileSync(flipJsonPath);
const flipActual = crypto.createHash('sha256').update(flipRaw).digest('hex');
const [flipExpected] = fs.readFileSync(flipShaPath, 'utf8').trim().split(/\s+/);
if (flipActual !== flipExpected) {
  console.error(`FAIL: PR gate-flip SHA-256 mismatch expected=${flipExpected} actual=${flipActual}`);
  process.exit(1);
}
const flip = JSON.parse(flipRaw.toString('utf8'));
const flipOk =
  flip.gateTransition === 'ERROR -> OK' &&
  flip.sonarBefore?.gateStatus === 'ERROR' &&
  flip.sonarAfter?.gateStatus === 'OK' &&
  flip.sonarAfter?.openIssues === 0 &&
  flip.tirion?.usedLiveLLM === true &&
  flip.tirion?.testSealIntact === true;
if (!flipOk) {
  console.error('FAIL: Live PR gate-flip audit checks did not pass', {
    prNumber: flip.prNumber,
    gateTransition: flip.gateTransition,
    usedLiveLLM: flip.tirion?.usedLiveLLM,
    testSealIntact: flip.tirion?.testSealIntact
  });
  process.exit(1);
}
console.log(
  `PASS: tirion-pr-gate-flip PR#${flip.prNumber} transition="${flip.gateTransition}" model=${flip.tirion.model} testSealIntact=${flip.tirion.testSealIntact}`
);
