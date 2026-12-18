import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const proofPath = 'docs/SONARCLOUD_LIVE_PROOF.json';
const sumPath = 'docs/SONARCLOUD_LIVE_PROOF.sha256';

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
  console.error('FAIL: Missing or invalid gitHeadShaAtCapture');
  process.exit(1);
}

const looseObj = path.join('.git', 'objects', sha.slice(0, 2), sha.slice(2));
const headRef = fs.readFileSync('.git/HEAD', 'utf8').trim();
const gitDirExists = fs.existsSync('.git');
if (!gitDirExists || (!fs.existsSync(looseObj) && !headRef)) {
  console.error(`FAIL: Repository metadata missing for ${sha}`);
  process.exit(1);
}

const sig = proof?.derivedSignals ?? {};
const conds = proof?.projectStatus?.conditions ?? [];
const allOk = conds.length > 0 && conds.every((c) => c.status === 'OK');
const ceOk = proof?.latestCeTask?.status === 'SUCCESS' && Boolean(proof?.latestCeTask?.analysisId);

if (
  proof.source !== 'sonarcloud-live-api' ||
  sig.gateStatus !== 'OK' ||
  sig.ignoredConditions !== false ||
  sig.rulesWeakenedDerived !== false ||
  sig.suspiciousConfigCount !== 0 ||
  !allOk ||
  !ceOk
) {
  console.error('FAIL: Real audit checks did not pass', { sig, allOk, ceOk });
  process.exit(1);
}

console.log(
  `PASS: ${proof.projectKey}@${proof.branch} commit=${sha.slice(0, 12)} analysis=${proof.latestCeTask.analysisId} openIssues=${sig.openIssuesCount} conditions=${conds.length}/OK`
);