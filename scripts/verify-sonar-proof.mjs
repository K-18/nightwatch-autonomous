import fs from 'node:fs';
import crypto from 'node:crypto';

const proofPath = 'docs/SONARCLOUD_LIVE_PROOF.json';
const sumPath = 'docs/SONARCLOUD_LIVE_PROOF.sha256';

const raw = fs.readFileSync(proofPath);
const actualHash = crypto.createHash('sha256').update(raw).digest('hex');
const sumLine = fs.readFileSync(sumPath, 'utf8').trim();
const [expectedHash] = sumLine.split(/\s+/);

if (actualHash !== expectedHash) {
  console.error(`FAIL: SHA-256 mismatch expected=${expectedHash} actual=${actualHash}`);
  process.exit(1);
}

const proof = JSON.parse(raw.toString('utf8'));
const status = proof?.projectStatus?.status;
const ignored = proof?.projectStatus?.ignoredConditions;
const weakened = proof?.rulesWeakened;
const conds = proof?.projectStatus?.conditions ?? [];
const allOk = conds.every((c) => c.status === 'OK');

if (proof.source !== 'sonarcloud-live' || status !== 'OK' || ignored !== false || weakened !== false || !allOk) {
  console.error('FAIL: Gate integrity check failed', { source: proof.source, status, ignored, weakened, allOk });
  process.exit(1);
}

console.log(`PASS: ${proof.projectKey}@${proof.branch} head=${proof.gitHeadSha} conditions=${conds.length}/OK sha256=${actualHash.slice(0, 12)}...`);
