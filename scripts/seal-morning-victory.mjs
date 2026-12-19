import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  const found = candidates.find((b) => fs.existsSync(b));
  if (!found) throw new Error('Fixed git binary not found in standard system directories');
  return found;
}

function sha256File(absPath) {
  if (!fs.existsSync(absPath)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

function readJson(absPath) {
  if (!fs.existsSync(absPath)) return null;
  return JSON.parse(fs.readFileSync(absPath, 'utf8'));
}

function findShiftLog(rootDir) {
  const candidates = [
    path.join(rootDir, 'runs', 'shift-6h-proof', 'shift.log'),
    path.join(rootDir, 'runs', 'shift-6h-proof', 'shift.jsonl'),
    path.join(rootDir, 'shift.log')
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function verifyExistingReceipt(rootDir) {
  const jsonPath = path.join(rootDir, 'docs', 'SHIFT_6H_VICTORY_RECEIPT.json');
  const shaPath = path.join(rootDir, 'docs', 'SHIFT_6H_VICTORY_RECEIPT.sha256');
  if (!fs.existsSync(jsonPath) || !fs.existsSync(shaPath)) {
    throw new Error('Missing docs/SHIFT_6H_VICTORY_RECEIPT.json or .sha256');
  }
  const expected = fs.readFileSync(shaPath, 'utf8').trim().split(' ')[0];
  const actual = sha256File(jsonPath);
  if (expected !== actual) {
    throw new Error(`Receipt hash mismatch: expected=${expected} actual=${actual}`);
  }
  const receipt = readJson(jsonPath);
  for (const [relPath, recordedHash] of Object.entries(receipt.artifactHashes || {})) {
    if (!recordedHash) continue;
    const currentHash = sha256File(path.join(rootDir, relPath));
    if (currentHash !== recordedHash) {
      throw new Error(`Artifact tamper or drift detected in ${relPath}`);
    }
  }
  console.log(JSON.stringify({
    verified: true,
    rag: receipt.summary?.rag,
    durationHours: receipt.summary?.durationHours,
    totalCycles: receipt.summary?.totalCycles,
    sonarOpenIssues: receipt.summary?.sonarOpenIssues,
    livePrUrl: receipt.summary?.livePrUrl,
    receiptSha256: actual
  }, null, 2));
}

function sealReceipt(rootDir) {
  const gitHead = execFileSync(resolveGitBin(), ['rev-parse', 'HEAD'], { cwd: rootDir, encoding: 'utf8' }).trim();
  const handover = readJson(path.join(rootDir, 'docs', 'MORNING_HANDOVER.json'));
  const sonar = readJson(path.join(rootDir, 'docs', 'SONARCLOUD_LIVE_PROOF.json'));
  const livePr = readJson(path.join(rootDir, 'docs', 'LIVE_CODEFIX_PR_PROOF.json'));
  const shiftLogAbs = findShiftLog(rootDir);

  const trackedArtifacts = [
    'MORNING_HANDOVER.md',
    'docs/MORNING_HANDOVER.json',
    'docs/MORNING_SLACK_PAYLOAD.json',
    'docs/MORNING_EMAIL_DIGEST.html',
    'docs/SONARCLOUD_LIVE_PROOF.json',
    'docs/LIVE_CODEFIX_PR_PROOF.json',
    'docs/JUDGE_AUDIT_REPORT.md'
  ];
  if (shiftLogAbs) {
    trackedArtifacts.push(path.relative(rootDir, shiftLogAbs).replaceAll('\\', '/'));
  }

  const artifactHashes = {};
  for (const rel of trackedArtifacts) {
    artifactHashes[rel] = sha256File(path.join(rootDir, rel));
  }

  const durationHours = Number(handover?.shift?.durationHours ?? 0);
  const rag = handover?.verdict?.rag || 'UNKNOWN';
  const payload = {
    schemaVersion: 'nightwatch-victory-chain-v1',
    sealedAt: new Date().toISOString(),
    gitHead,
    stage01Met: durationHours >= 6 && rag === 'GREEN',
    summary: {
      rag,
      label: handover?.verdict?.label || 'UNKNOWN',
      startTs: handover?.shift?.startTs || null,
      endTs: handover?.shift?.endTs || null,
      durationHours,
      totalCycles: handover?.shift?.totalCycles ?? 0,
      passedCycles: handover?.shift?.passedCycles ?? 0,
      failedCycles: handover?.shift?.failedCycles ?? 0,
      restarts: handover?.shift?.restarts ?? 0,
      omegaBm25Hits: handover?.omega?.totalHits ?? 0,
      patchProvider: handover?.shift?.patchProvider || 'tirion-cli',
      sonarGate: sonar?.derivedSignals?.gateStatus || 'UNKNOWN',
      sonarOpenIssues: sonar?.derivedSignals?.openIssuesCount ?? -1,
      livePrUrl: livePr?.prUrl || livePr?.compareUrl || null
    },
    artifactHashes
  };

  const serialized = JSON.stringify(payload, null, 2) + '\n';
  const digest = crypto.createHash('sha256').update(serialized).digest('hex');
  const jsonPath = path.join(rootDir, 'docs', 'SHIFT_6H_VICTORY_RECEIPT.json');
  const shaPath = path.join(rootDir, 'docs', 'SHIFT_6H_VICTORY_RECEIPT.sha256');
  fs.writeFileSync(jsonPath, serialized, 'utf8');
  fs.writeFileSync(shaPath, `${digest}  docs/SHIFT_6H_VICTORY_RECEIPT.json\n`, 'utf8');

  console.log(JSON.stringify({ sealed: true, stage01Met: payload.stage01Met, rag, durationHours, receiptSha256: digest }, null, 2));
}

const rootDir = process.cwd();
if (process.argv.includes('--verify')) {
  verifyExistingReceipt(rootDir);
} else {
  sealReceipt(rootDir);
}