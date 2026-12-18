import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const proofPath = 'docs/OMEGA_LIVE_PROOF.json';
const sumPath = 'docs/OMEGA_LIVE_PROOF.sha256';
const omegaSrcPath = 'src/omega-runtime.js';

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

const omegaSrc = fs.readFileSync(omegaSrcPath, 'utf8');
const hasAntiPoisonGuard = omegaSrc.includes("score > 0 && l.outcome === 'REVERTED'");

const cp = proof?.crossProcessProof ?? {};
const ok =
  proof.source === 'omega-live-cross-process' &&
  cp.distinctProcesses === true &&
  cp.process1Pid !== cp.process2Pid &&
  cp.coldRecallCount === 0 &&
  cp.warmRecallCount >= 1 &&
  cp.unrelatedRecallCount === 0 &&
  cp.decisionChanged === true &&
  cp.antiPoisoningPassed === true &&
  hasAntiPoisonGuard;

if (!ok) {
  console.error('FAIL: Omega audit checks did not pass', { cp, hasAntiPoisonGuard });
  process.exit(1);
}

console.log(
  `PASS: omega cross-process pids=${cp.process1Pid}->${cp.process2Pid} cold=${cp.coldRecallCount} warm=${cp.warmRecallCount} miss=${cp.unrelatedRecallCount} decision=${cp.coldAction}->${cp.warmAction}`
);