import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSafeBin } from '../src/safe-exec.js';
import { computeTestSeal } from '../src/security.js';
import { runTirionSecretsGate } from '../src/omega-crew/tirion-native-gates.js';
import { buildOmegaVerifiedEnvelope, buildOmegaReconciliationBrief } from '../src/omega-crew/handoff-receipts.js';

const REPO = 'K-18/nightwatch-autonomous';
const SONAR_PROJECT = 'K-18_nightwatch-autonomous';
const TARGET_SRC = 'src/omega-crew/pr-triage-scoring.js';
const TARGET_TEST = 'test/pr-triage-scoring.test.js';

function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  const found = candidates.find((b) => fs.existsSync(b));
  if (!found) throw new Error('Fixed git binary not found');
  return found;
}

const GIT = resolveGitBin();
const git = (cwd, args) => execFileSync(GIT, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function extractSealDigest(sealVal, testFilePath) {
  if (typeof sealVal === 'string') return sealVal;
  if (sealVal && typeof sealVal === 'object') {
    const known = sealVal.seal || sealVal.hash || sealVal.digest || sealVal.sha256;
    if (typeof known === 'string' && known.length > 0) return known;
  }
  return crypto.createHash('sha256').update(fs.readFileSync(testFilePath)).digest('hex');
}

function buildCleanTirionEnv() {
  const exact = new Set([
    'PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'ComSpec',
    'WINDIR', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA',
    'APPDATA', 'HOME', 'PATHEXT', 'HOMEDRIVE', 'HOMEPATH', 'TIRION_HOME'
  ]);
  const prefixes = ['GEMINI_', 'GOOGLE_', 'OPENAI_', 'OPENROUTER_', 'GROQ_', 'ANTHROPIC_', 'SONAR_', 'TIRION_CONFIG_'];
  const clean = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    const ok = exact.has(k) || prefixes.some((p) => k.startsWith(p));
    if (!ok) continue;
    const str = String(v);
    if (str.length <= 8192) clean[k] = str;
  }
  return clean;
}

async function fetchPrMetadata(prNumber) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/pulls/${prNumber}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'NightWatch-GateFlip' },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`GitHub PR #${prNumber} API HTTP ${res.status}`);
  return res.json();
}

async function querySonarPr(prNumber) {
  const gateUrl = `https://sonarcloud.io/api/qualitygates/project_status?projectKey=${SONAR_PROJECT}&pullRequest=${prNumber}`;
  const issuesUrl = `https://sonarcloud.io/api/issues/search?componentKeys=${SONAR_PROJECT}&pullRequest=${prNumber}&resolved=false&ps=20`;
  const gateRes = await fetch(gateUrl, { signal: AbortSignal.timeout(12000) });
  if (!gateRes.ok) return null;
  const gateJson = await gateRes.json();
  const issuesRes = await fetch(issuesUrl, { signal: AbortSignal.timeout(12000) });
  const issuesJson = issuesRes.ok ? await issuesRes.json() : { total: 0, issues: [] };
  const issues = (issuesJson.issues || []).map((i) => ({
    rule: i.rule,
    severity: i.severity,
    component: i.component,
    line: i.line,
    message: i.message
  }));
  return {
    gateStatus: gateJson?.projectStatus?.status || 'UNKNOWN',
    openIssues: Number(issuesJson.total ?? issues.length),
    issues
  };
}

async function pollSonarUntil(prNumber, predicate, label, maxAttempts = 40) {
  for (let i = 1; i <= maxAttempts; i += 1) {
    await new Promise((r) => setTimeout(r, 6000));
    try {
      const snap = await querySonarPr(prNumber);
      if (snap) {
        console.log(`[${i}/${maxAttempts}] PR #${prNumber} SonarCloud (${label}): GATE=${snap.gateStatus} | OPEN_ISSUES=${snap.openIssues}`);
        if (predicate(snap)) return snap;
      } else {
        console.log(`[${i}/${maxAttempts}] Waiting for SonarCloud PR #${prNumber} (${label})...`);
      }
    } catch (err) {
      console.log(`[${i}/${maxAttempts}] Poll retry (${label}): ${err.message}`);
    }
  }
  throw new Error(`Timed out waiting for SonarCloud PR #${prNumber} (${label})`);
}

function buildTirionPrompt(prNumber, sonarBefore, reconciliationBrief, currentSource) {
  const issueLines = sonarBefore.issues.map((i) => `- [${i.rule}] line ${i.line || '?'}: ${i.message}`).join('\n');
  return [
    `You are NightWatch Autonomous Tirion Fixer remediating live GitHub PR #${prNumber}.`,
    `Edit ONLY ${TARGET_SRC}. Do NOT edit ${TARGET_TEST} or any other file.`,
    'Do NOT run any shell, terminal, git, or test commands. Our harness runs node --test and security scans externally.',
    'Use your file edit/write tool once on the target file, then exit immediately.',
    '',
    'Omega Verification Reconciliation Brief:',
    reconciliationBrief,
    '',
    'Live SonarCloud PR Issues to fix:',
    issueLines || '- Fix S2871 numeric sort, S3923 identical ternary branch, and S1481 unused variable.',
    '',
    `Current contents of ${TARGET_SRC}:`,
    '```js',
    currentSource.trimEnd(),
    '```',
    '',
    'Required behavior:',
    '1. sortRiskScores(scores) must sort numbers ascending numerically using a compare function.',
    "2. formatTriageSeverity(score, isCritical) must remove any unused variable and return 'HIGH' when isCritical is true, 'MEDIUM' when false, paired with ':BLOCK' for score > 80 and ':WATCH' otherwise.",
    '3. Keep zero SonarCloud issues and make the single edit right now without invoking a shell.'
  ].join('\n');
}

function buildModelWaterfall() {
  const primaryProfile = process.env.NIGHTWATCH_TIRION_PROVIDER || 'google-2';
  const primaryModel = process.env.NIGHTWATCH_TIRION_MODEL || 'gemini-3.5-flash-lite';
  const backupProfile = process.env.NIGHTWATCH_TIRION_BACKUP_PROVIDER || 'google';
  const backupModel = process.env.NIGHTWATCH_TIRION_BACKUP_MODEL || 'gemini-3.5-flash';
  const list = [
    { profile: primaryProfile, model: primaryModel, timeoutSec: '120', timeoutMs: 135000 }
  ];
  if (backupProfile !== primaryProfile) {
    list.push({ profile: backupProfile, model: primaryModel, timeoutSec: '120', timeoutMs: 135000 });
  }
  list.push({ profile: backupProfile, model: backupModel, timeoutSec: '120', timeoutMs: 135000 });
  return list;
}

function invokeSingleTirionAttempt(wtDir, childEnv, att, promptText) {
  console.log(`[Tirion] Dispatching live headless tirion (${att.profile}/${att.model}, timeout=${att.timeoutSec}s)...`);
  const args = [
    '--ephemeral', '--quiet', '--no-subagents', '--no-memory-auto-save',
    '--timeout', att.timeoutSec,
    '--build-provider-profile', att.profile,
    '--build-base-model', att.model,
    '--prompt', promptText
  ];
  let lastOutput = '';
  try {
    const res = runSafeBin('tirion', args, { cwd: wtDir, env: childEnv, timeout: att.timeoutMs });
    lastOutput = (res.stdout || res.stderr || '').trim();
  } catch (err) {
    lastOutput = err.message;
    console.log(`[Tirion] ${att.profile}/${att.model} exited non-zero: ${err.message.slice(0, 180)}`);
  }
  const diff = git(wtDir, ['diff', '--', TARGET_SRC]);
  return { diff, lastOutput };
}

function verifyCandidateDiff(wtDir, testFilePath, testSealBefore) {
  const testSealAfter = extractSealDigest(computeTestSeal([testFilePath]), testFilePath);
  const testDiff = git(wtDir, ['diff', '--', TARGET_TEST]);
  if (testSealBefore !== testSealAfter || testDiff.length > 0) {
    return { ok: false, reason: `TEST_SEAL_VIOLATION: Never modify ${TARGET_TEST}`, testSealAfter, testTampered: true };
  }
  try {
    const testRun = execFileSync(process.execPath, ['--test', TARGET_TEST], { cwd: wtDir, encoding: 'utf8' });
    return { ok: true, testRun, testSealAfter, testTampered: false };
  } catch (err) {
    const detail = (err.stdout || err.stderr || err.message || '').toString().trim().slice(-220);
    return { ok: false, reason: `UNIT_TEST_FAILED: ${detail}`, testSealAfter, testTampered: false };
  }
}

function runVerifiedTirionAttempt(wtDir, prNumber, sonarBefore, testSealBefore, testFilePath) {
  const childEnv = buildCleanTirionEnv();
  const attempts = buildModelWaterfall();
  let blockers = sonarBefore.issues.map((i) => `${i.rule}@L${i.line}: ${i.message}`);
  let caughtTestTamper = false;
  let lastErr = '';

  for (let i = 0; i < attempts.length; i += 1) {
    const turn = i + 1;
    const att = attempts[i];
    const currentSource = fs.readFileSync(path.join(wtDir, TARGET_SRC), 'utf8');
    const envelope = buildOmegaVerifiedEnvelope({
      verified: false,
      summary: `SonarCloud PR #${prNumber} gate=${sonarBefore.gateStatus} (${sonarBefore.openIssues} issues) [turn ${turn}]`,
      blockers
    });
    const brief = buildOmegaReconciliationBrief(envelope, TARGET_SRC);
    const promptText = buildTirionPrompt(prNumber, sonarBefore, brief, currentSource);
    const { diff, lastOutput } = invokeSingleTirionAttempt(wtDir, childEnv, att, promptText);
    lastErr = lastOutput;

    if (diff.length === 0) {
      git(wtDir, ['checkout', '--', TARGET_TEST]);
      console.log(`[Tirion] ${att.profile}/${att.model} left no diff in ${TARGET_SRC}; trying next provider/model...`);
      continue;
    }

    const check = verifyCandidateDiff(wtDir, testFilePath, testSealBefore);
    if (check.ok) {
      return {
        tirionRes: {
          ok: true,
          provider: 'live-llm:tirion-cli',
          model: `${att.profile}/${att.model}`,
          outputTail: lastOutput.slice(-400),
          diff
        },
        reconciliationBrief: brief,
        testRun: check.testRun,
        testSealAfter: check.testSealAfter,
        caughtTestTamper,
        turnsUsed: turn
      };
    }

    if (check.testTampered) caughtTestTamper = true;
    lastErr = check.reason;
    console.log(`[Self-Heal] Turn ${turn} rejected (${check.reason.slice(0, 140)}); resetting worktree and retrying...`);
    git(wtDir, ['checkout', '--', TARGET_SRC, TARGET_TEST]);
    blockers = [...blockers, check.reason.slice(0, 200)];
  }
  throw new Error('All live headless Tirion CLI attempts failed verification: ' + lastErr.slice(0, 260));
}

function writeSignedFlipProof(repoDir, payload) {
  const jsonPath = path.join(repoDir, 'docs', 'LIVE_PR_GATE_FLIP_PROOF.json');
  const shaPath = path.join(repoDir, 'docs', 'LIVE_PR_GATE_FLIP_PROOF.sha256');
  const serialized = JSON.stringify(payload, null, 2) + '\n';
  const digest = crypto.createHash('sha256').update(serialized).digest('hex');
  fs.writeFileSync(jsonPath, serialized, 'utf8');
  fs.writeFileSync(shaPath, `${digest}  docs/LIVE_PR_GATE_FLIP_PROOF.json\n`, 'utf8');
  return digest;
}

async function main() {
  const prArgIdx = process.argv.indexOf('--pr');
  const prNumber = prArgIdx !== -1 ? Number(process.argv[prArgIdx + 1]) : 2;
  const repoDir = process.cwd();
  const pr = await fetchPrMetadata(prNumber);
  const branchName = pr?.head?.ref;
  if (!branchName) throw new Error(`Could not resolve head branch for PR #${prNumber}`);

  console.log(`Target PR #${prNumber}: ${pr.html_url} (branch=${branchName})`);
  const sonarBefore = await querySonarPr(prNumber);
  if (!sonarBefore || (sonarBefore.gateStatus !== 'ERROR' && sonarBefore.openIssues === 0)) {
    throw new Error(`Expected PR #${prNumber} to be in ERROR state first, got: ${JSON.stringify(sonarBefore)}`);
  }
  console.log('CONFIRMED SONARCLOUD BEFORE STATE:', JSON.stringify(sonarBefore, null, 2));

  git(repoDir, ['fetch', 'origin', branchName]);
  const wtDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-pr2-fix-'));
  try {
    git(repoDir, ['worktree', 'add', '-B', branchName, wtDir, `origin/${branchName}`]);
    const beforeSha = git(wtDir, ['rev-parse', 'HEAD']);
    const testFilePath = path.join(wtDir, TARGET_TEST);
    const testSealBefore = extractSealDigest(computeTestSeal([testFilePath]), testFilePath);

    const { tirionRes, reconciliationBrief, testRun, testSealAfter, caughtTestTamper, turnsUsed } =
      runVerifiedTirionAttempt(wtDir, prNumber, sonarBefore, testSealBefore, testFilePath);

    const secretsGate = runTirionSecretsGate(wtDir);
    if (!secretsGate.ok) {
      throw new Error('SECURITY VIOLATION: Tirion secrets scan failed: ' + JSON.stringify(secretsGate));
    }

    git(wtDir, ['add', TARGET_SRC]);
    git(wtDir, ['commit', '-m', `fix(tirion): live headless ${tirionRes.model} remediation for PR #${prNumber} (S2871, S3923)`]);
    const afterSha = git(wtDir, ['rev-parse', 'HEAD']);
    git(wtDir, ['push', 'origin', branchName]);
    console.log(`\nPushed genuine Tirion fix commit ${afterSha.slice(0, 10)} to PR #${prNumber}!`);
    console.log('--- TIRION DIFF ---\n' + tirionRes.diff + '\n-------------------');

    const sonarAfter = await pollSonarUntil(
      prNumber,
      (s) => s.gateStatus === 'OK' && s.openIssues === 0,
      'expecting ERROR -> OK flip'
    );

    const proof = {
      schemaVersion: 'nightwatch-live-pr-gate-flip-v1',
      capturedAt: new Date().toISOString(),
      repo: REPO,
      sonarProject: SONAR_PROJECT,
      prNumber,
      prUrl: pr.html_url,
      branch: branchName,
      targetFile: TARGET_SRC,
      testFile: TARGET_TEST,
      beforeCommitSha: beforeSha,
      afterCommitSha: afterSha,
      sonarBefore,
      sonarAfter,
      gateTransition: `${sonarBefore.gateStatus} -> ${sonarAfter.gateStatus}`,
      tirion: {
        provider: tirionRes.provider,
        model: tirionRes.model,
        usedLiveLLM: true,
        turnsUsed,
        caughtTestTamper,
        testSealIntact: testSealBefore === testSealAfter,
        testSealHash: testSealBefore,
        secretsGateOutcome: secretsGate.outcome,
        diff: tirionRes.diff
      },
      omegaReconciliationBrief: reconciliationBrief,
      unitTestSummary: testRun.trim().split('\n').slice(-6).join('\n')
    };

    const sha256 = writeSignedFlipProof(repoDir, proof);
    console.log(`\nPASS: LIVE HEADLESS TIRION PR #${prNumber} FLIPPED ${proof.gateTransition} (0 open issues)!`);
    console.log(`PR URL: ${pr.html_url}`);
    console.log(`Signed Proof: docs/LIVE_PR_GATE_FLIP_PROOF.json (sha256=${sha256.slice(0, 16)}...)`);
  } finally {
    try { git(repoDir, ['worktree', 'remove', '--force', wtDir]); } catch { /* ignore */ }
    fs.rmSync(wtDir, { recursive: true, force: true });
  }
}

await main();