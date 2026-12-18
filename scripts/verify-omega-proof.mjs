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
const hasHashInvalidation = omegaSrc.includes('l.fileHash !== activeHash');
const hasTriageInjection = omegaSrc.includes('memoryContextApplied:');

const cp = proof?.crossProcessProof ?? {};
const ok =
  proof.source === 'omega-live-cross-process' &&
  cp.distinctProcesses === true &&
  cp.coldRecallCount === 0 &&
  cp.compactedLessonsCount === 1 &&
  cp.dedupOccurrences === 2 &&
  cp.warmRecallCount >= 1 &&
  cp.unrelatedRecallCount === 0 &&
  cp.triageMemoryInjected === true &&
  cp.decisionChanged === true &&
  cp.antiPoisoningPassed === true &&
  cp.postEditRecallCount === 0 &&
  cp.autoInvalidationPassed === true &&
  hasAntiPoisonGuard &&
  hasHashInvalidation &&
  hasTriageInjection;

if (!ok) {
  console.error('FAIL: Omega 20/10 audit checks did not pass', {
    cp,
    hasAntiPoisonGuard,
    hasHashInvalidation,
    hasTriageInjection,
  });
  process.exit(1);
}

console.log(
  `PASS: omega 3-proc pids=${cp.process1Pid}->${cp.process2Pid}->${cp.process3Pid} dedup=${cp.dedupOccurrences}->${cp.compactedLessonsCount} warm=${cp.warmRecallCount} miss=${cp.unrelatedRecallCount} postEdit=${cp.postEditRecallCount} flow=${cp.coldAction}->${cp.warmAction}->${cp.postEditAction}`
);