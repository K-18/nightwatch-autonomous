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