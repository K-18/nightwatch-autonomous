import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PROOF_JSON = path.resolve('docs', 'LIVE_CODEFIX_PR_PROOF.json');
const PROOF_SHA = path.resolve('docs', 'LIVE_CODEFIX_PR_PROOF.sha256');
const REPO = 'K-18/nightwatch-autonomous';
const SONAR_PROJECT = 'K-18_nightwatch-autonomous';

if (!fs.existsSync(PROOF_JSON)) {
  throw new Error('Missing docs/LIVE_CODEFIX_PR_PROOF.json');
}

const proof = JSON.parse(fs.readFileSync(PROOF_JSON, 'utf8'));
const pullsRes = await fetch(`https://api.github.com/repos/${REPO}/pulls?state=all&per_page=30`, {
  headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'nightwatch-autonomous' },
  signal: AbortSignal.timeout(15000)
});
if (!pullsRes.ok) {
  throw new Error('GitHub public pulls API returned HTTP ' + pullsRes.status);
}

const pulls = await pullsRes.json();
const match = pulls.find((p) => p?.head?.ref === proof.fixBranch && p?.base?.ref === proof.baseBranch)
  || pulls.find((p) => p?.head?.ref === proof.fixBranch);

if (!match) {
  console.log('NO_OPEN_PR_FOUND_YET for branch:', proof.fixBranch);
  console.log('Open this URL in your browser and click "Create pull request", then re-run `npm run pr:sync`:');
  console.log(proof.compareUrl);
  process.exit(0);
}

let sonarPrGate = null;
try {
  const sRes = await fetch(
    `https://sonarcloud.io/api/qualitygates/project_status?projectKey=${SONAR_PROJECT}&pullRequest=${match.number}`,
    { signal: AbortSignal.timeout(10000) }
  );
  if (sRes.ok) {
    const sData = await sRes.json();
    sonarPrGate = sData?.projectStatus?.status || null;
  }
} catch {
  sonarPrGate = null;
}

const updated = {
  ...proof,
  prStatus: 'PR_OPENED_VERIFIED',
  prNumber: match.number,
  prUrl: match.html_url,
  prState: match.state,
  sonarPrGate,
  syncedAt: new Date().toISOString()
};

const serialized = JSON.stringify(updated, null, 2) + '\n';
const digest = crypto.createHash('sha256').update(serialized).digest('hex');
fs.writeFileSync(PROOF_JSON, serialized, 'utf8');
fs.writeFileSync(PROOF_SHA, `${digest}  docs/LIVE_CODEFIX_PR_PROOF.json\n`, 'utf8');

console.log(JSON.stringify({
  ok: true,
  prNumber: updated.prNumber,
  prUrl: updated.prUrl,
  prState: updated.prState,
  sonarPrGate: updated.sonarPrGate,
  sha256: digest
}, null, 2));

spawnSync(process.execPath, ['scripts/generate-morning-handover.mjs'], { stdio: 'inherit' });
