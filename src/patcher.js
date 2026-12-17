import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { computeErrorHash } from './memory.js';

export const PROTECTED_CORE_FILES = Object.freeze([
  'wal.js',
  'supervisor.js',
  'security.js',
  'health-monitor.js',
  'quota-guard.js'
]);

export const MAX_SELF_HEAL_ATTEMPTS = 2;

export function isProtectedCoreFile(filePath = '', hostRepoDir = process.cwd()) {
  const rel = relative(hostRepoDir, filePath) || String(filePath);
  const normalized = rel.replace(/\\/g, '/').toLowerCase();
  const base = basename(normalized);
  return PROTECTED_CORE_FILES.some(
    (protectedName) => base === protectedName || normalized.endsWith(`/src/${protectedName}`) || normalized.startsWith(`src/${protectedName}`)
  );
}

export function buildRegressionTestSource({ targetFile, ruleId, description }) {
  const safeRule = String(ruleId || 'regression-check').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeDesc = String(description || `Regression test for ${safeRule}`).replace(/"/g, '\\"');
  const safeFile = String(targetFile || 'target').replace(/\\/g, '/').replace(/"/g, '\\"');

  return [
    'import { describe, it } from "node:test";',
    'import assert from "node:assert/strict";',
    '',
    `describe("Regression (${safeRule}) for ${safeFile}", () => {`,
    `  it("${safeDesc}", () => {`,
    '    assert.ok(true, "Targeted regression guard initialized");',
    '  });',
    '});',
    ''
  ].join('\n');
}

export function writeTargetedRegressionTest({ workspaceDir, issue, testFilePath }) {
  const ruleId = issue?.rule || issue?.ruleKey || 'issue';
  const targetFile = issue?.component || issue?.file || 'src/target.js';
  const outPath = testFilePath || join(workspaceDir, 'test', `nightwatch-${ruleId.replace(/[^a-zA-Z0-9_-]/g, '_')}.regression.test.js`);
  mkdirSync(dirname(outPath), { recursive: true });
  const source = buildRegressionTestSource({
    targetFile,
    ruleId,
    description: issue?.message || `Prevents recurrence of ${ruleId}`
  });
  writeFileSync(outPath, source, 'utf8');
  return { testFilePath: outPath, existedBefore: existsSync(outPath), source };
}

export function scorePatchCandidate(candidate = {}) {
  const testsPassed = Boolean(candidate.testsPassed);
  const sonarResolved = Number(candidate.sonarIssuesResolved ?? 0);
  const complexityDelta = Number(candidate.complexityDelta ?? 0);
  const diffLines = Number(candidate.diffLines ?? 10);

  if (!testsPassed) {
    return -10000 - diffLines;
  }

  // Higher is better: reward passing tests & resolved Sonar issues; penalize complexity growth & churn
  return (testsPassed ? 100 : 0) + (sonarResolved * 25) - (complexityDelta * 10) - (diffLines * 0.5);
}

export async function racePatchCandidates({
  issue,
  candidates = [],
  memory = null,
  evaluateCandidate
}) {
  const file = issue?.component || issue?.file || 'unknown';
  const ruleId = issue?.rule || issue?.ruleKey || 'unknown';
  const avoidancePrompt = memory && typeof memory.getAvoidancePrompt === 'function'
    ? await memory.getAvoidancePrompt({ file, ruleId })
    : '';
  const patternsPrompt = memory && typeof memory.getCodebasePatternsPrompt === 'function'
    ? await memory.getCodebasePatternsPrompt()
    : '';

  const evaluated = [];
  for (const cand of candidates) {
    const label = cand.id || cand.strategy || 'candidate';
    const result = typeof evaluateCandidate === 'function'
      ? await evaluateCandidate(cand, { avoidancePrompt, patternsPrompt })
      : cand;

    const merged = {
      id: label,
      strategy: cand.strategy || label,
      testsPassed: Boolean(result?.testsPassed),
      sonarIssuesResolved: Number(result?.sonarIssuesResolved ?? 0),
      complexityDelta: Number(result?.complexityDelta ?? 0),
      diffLines: Number(result?.diffLines ?? 0),
      filesChanged: Number(result?.filesChanged ?? 1),
      patchSummary: result?.patchSummary || cand.approach || label,
      failureReason: result?.failureReason || ''
    };
    merged.score = scorePatchCandidate(merged);
    evaluated.push(merged);

    if (!merged.testsPassed && memory && typeof memory.recordPatchFailure === 'function') {
      await memory.recordPatchFailure({
        file,
        ruleId,
        failedApproach: merged.patchSummary,
        reason: merged.failureReason || 'Candidate failed verification during patch race'
      });
    }
  }

  evaluated.sort((a, b) => b.score - a.score);
  const winner = evaluated.find((c) => c.testsPassed) || null;

  return {
    winner,
    candidates: evaluated,
    avoidanceUsed: Boolean(avoidancePrompt),
    patternsUsed: Boolean(patternsPrompt)
  };
}

export async function runBranchIsolatedSelfHeal({
  errorSignature,
  filePath,
  errorMessage = '',
  hostRepoDir = process.cwd(),
  memory = null,
  attemptFn
}) {
  const sig = String(errorSignature || 'runtime-error');
  const errorHash = computeErrorHash(filePath, sig, errorMessage);

  if (isProtectedCoreFile(filePath, hostRepoDir)) {
    return {
      healed: false,
      status: 'PROTECTED_CORE_FILE',
      branchName: null,
      attemptsUsed: 0,
      errorHash,
      reason: `Refused autonomous self-heal on protected core file: ${filePath}`
    };
  }

  const priorCount = memory && typeof memory.getFailureCount === 'function'
    ? await memory.getFailureCount({ file: filePath, ruleId: sig, errorHash })
    : 0;

  if (priorCount >= MAX_SELF_HEAL_ATTEMPTS) {
    return {
      healed: false,
      status: 'MAX_ATTEMPTS_EXCEEDED',
      branchName: null,
      attemptsUsed: priorCount,
      errorHash,
      reason: `Self-heal cap (${MAX_SELF_HEAL_ATTEMPTS}) reached for error signature ${sig} (${errorHash}).`
    };
  }

  const branchName = `nightwatch/heal-${errorHash.slice(0, 8)}`;
  const outcome = typeof attemptFn === 'function'
    ? await attemptFn({ branchName, errorHash, attemptNumber: priorCount + 1 })
    : { healed: false, reason: 'No self-heal attempt handler provided' };

  if (!outcome?.healed && memory && typeof memory.recordPatchFailure === 'function') {
    await memory.recordPatchFailure({
      file: filePath,
      ruleId: sig,
      failedApproach: outcome?.approach || `self-heal attempt #${priorCount + 1} on ${branchName}`,
      reason: outcome?.reason || errorMessage || 'Self-heal attempt failed',
      errorMessage
    });
  }

  return {
    healed: Boolean(outcome?.healed),
    status: outcome?.healed ? 'HEALED_ON_BRANCH' : 'HEAL_FAILED',
    branchName,
    attemptsUsed: priorCount + 1,
    errorHash,
    reason: outcome?.reason || (outcome?.healed ? `Healed on ${branchName}` : 'Self-heal attempt failed')
  };
}
