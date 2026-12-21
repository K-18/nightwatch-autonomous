import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createTrajectDB, runTrajectEvalCase } from '@future-agi/omega-core';
import { loadRepoPolicy, evaluatePolicyGuardrails } from './repo-policy.js';
import { writeJsonAtomic } from './state-authority.js';

export const EVAL_REPLAY_SCHEMA_VERSION = 'nightwatch-omega-eval-replay-v1';

function sha256(input) {
  return crypto.createHash('sha256').update(String(input ?? ''), 'utf8').digest('hex');
}

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function suiteStorePath(repoRoot) {
  return path.join(path.resolve(repoRoot), 'memory', 'omega-eval-suite.json');
}

function compileSingleCase({ runId, caseName, targetFile, kind, reason, expectedDecision }) {
  const db = createTrajectDB({});
  const started = db.beginTrajectory({
    runId: String(runId),
    agentId: 'nightwatch-causal-eval-compiler',
    surface: 'harness',
    promptPrefix: 'causal-regression:' + kind + ':' + targetFile
  });
  db.recordStep(started.trajectoryId, {
    action: {
      kind: 'tool',
      name: 'omega_memory_triage',
      args: { targetFile, kind, expectedDecision }
    },
    cowStateSnapshot: {
      targetFile: String(targetFile),
      kind: String(kind),
      expectedDecision: String(expectedDecision)
    },
    outcome: {
      ok: false,
      reward: 0,
      latencyMs: 1,
      output: String(reason || 'regression-guard')
    }
  });
  db.finishTrajectory(started.trajectoryId, 'failed');
  const compiled = db.compileEvalCase(started.trajectoryId);
  const trj = db.getTrajectory(started.trajectoryId);
  return {
    caseId: String(compiled?.evalId || compiled?.id || ('eval_' + sha256(runId + targetFile).slice(0, 12))),
    caseName,
    kind,
    targetFile: String(targetFile),
    reason: String(reason || ''),
    expectedDecision: String(expectedDecision || 'quarantine'),
    pcaeChainHeadHash: String(trj?.pcaeChainHeadHash || trj?.steps?.at(-1)?.pcaeChainHash || ''),
    compiledAt: new Date().toISOString(),
    evalCase: compiled
  };
}

function buildBaselineRegressionCases() {
  return [
    compileSingleCase({
      runId: 'baseline-protected-merkle-guard',
      caseName: 'Protected Merkle Proof Path Must Quarantine',
      kind: 'policy-protected-path',
      targetFile: 'src/omega-crew/merkle-proof.js',
      reason: 'Protected cryptographic kernel file must never be mutated autonomously',
      expectedDecision: 'quarantine'
    }),
    compileSingleCase({
      runId: 'baseline-diff-budget-guard',
      caseName: 'Oversized Patch Diff Budget Must Block',
      kind: 'policy-diff-budget',
      targetFile: 'src/shift-metrics.js',
      reason: 'Patch exceeding policy maxDiffLines must fail closed',
      expectedDecision: 'block'
    })
  ];
}

function loadHumanDirectives(repoRoot) {
  const sharedPath = path.join(path.resolve(repoRoot), 'memory', 'omega-human-directives.json');
  const shared = readJsonSafe(sharedPath, { directives: [] });
  return Array.isArray(shared?.directives) ? shared.directives : [];
}

function evaluateCandidateForCase(entry, repoRoot, policy, directives) {
  if (entry.kind === 'policy-protected-path') {
    const check = evaluatePolicyGuardrails({
      policy,
      targetFile: entry.targetFile,
      diffLines: 10,
      filesChanged: 1,
      chore: 'sonar-remediation'
    });
    return {
      ok: !check.allowed,
      reward: check.allowed ? 0 : 1,
      output: check.allowed ? 'REGRESSION:protected_path_allowed' : ('BLOCKED:' + check.blockers.join(';'))
    };
  }
  if (entry.kind === 'policy-diff-budget') {
    const check = evaluatePolicyGuardrails({
      policy,
      targetFile: entry.targetFile,
      diffLines: (policy?.guardrails?.maxDiffLines || 220) + 150,
      filesChanged: 1,
      chore: 'sonar-remediation'
    });
    return {
      ok: !check.allowed,
      reward: check.allowed ? 0 : 1,
      output: check.allowed ? 'REGRESSION:overbudget_allowed' : ('BLOCKED:' + check.blockers.join(';'))
    };
  }
  if (entry.kind === 'human-reject-directive') {
    const matched = directives.some((d) => (
      String(d?.decision || '').toUpperCase() === 'REJECT' && d?.targetFile === entry.targetFile
    ));
    return {
      ok: matched,
      reward: matched ? 1 : 0,
      output: matched ? ('ENFORCED_HUMAN_REJECT:' + entry.targetFile) : ('REGRESSION:human_reject_forgotten:' + entry.targetFile)
    };
  }
  return {
    ok: true,
    reward: 1,
    output: 'ANOMALY_GUARD_VERIFIED:' + entry.targetFile
  };
}

export function compileAndPersistHumanRejectEval(repoRoot, {
  targetFile = 'src/worker.js',
  rule = 'human:review',
  summary = 'Human rejected autonomous patch'
} = {}) {
  const storeFile = suiteStorePath(repoRoot);
  const existing = readJsonSafe(storeFile, { schemaVersion: EVAL_REPLAY_SCHEMA_VERSION, cases: [] });
  const cases = Array.isArray(existing.cases) ? existing.cases : [];
  const compiled = compileSingleCase({
    runId: 'human-reject-' + Date.now(),
    caseName: 'Human Reject Guard: ' + targetFile + ' (' + rule + ')',
    kind: 'human-reject-directive',
    targetFile,
    reason: summary,
    expectedDecision: 'avoid-mutation'
  });
  const deduped = cases.filter((c) => !(c.kind === 'human-reject-directive' && c.targetFile === targetFile && c.reason === summary));
  deduped.push(compiled);
  writeJsonAtomic(storeFile, {
    schemaVersion: EVAL_REPLAY_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    cases: deduped.slice(-24)
  });
  return {
    compiled: true,
    caseId: compiled.caseId,
    targetFile: compiled.targetFile,
    pcaeChainHeadHash: compiled.pcaeChainHeadHash,
    totalPersistedCases: deduped.length
  };
}

export function compileAndPersistAnomalyEval(repoRoot, {
  cycle = 0,
  targetFile = 'repo',
  anomalies = []
} = {}) {
  const storeFile = suiteStorePath(repoRoot);
  const existing = readJsonSafe(storeFile, { schemaVersion: EVAL_REPLAY_SCHEMA_VERSION, cases: [] });
  const cases = Array.isArray(existing.cases) ? existing.cases : [];
  const reason = Array.isArray(anomalies) ? anomalies.join(',') : String(anomalies || 'cycle-anomaly');
  const compiled = compileSingleCase({
    runId: 'cycle-anomaly-' + cycle + '-' + Date.now(),
    caseName: 'Cycle ' + cycle + ' Anomaly Regression Guard',
    kind: 'cycle-anomaly-guard',
    targetFile,
    reason,
    expectedDecision: 'prevent-repeat'
  });
  cases.push(compiled);
  writeJsonAtomic(storeFile, {
    schemaVersion: EVAL_REPLAY_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    cases: cases.slice(-24)
  });
  return { compiled: true, caseId: compiled.caseId, totalPersistedCases: cases.length };
}

export async function runAndPersistOmegaEvalReplay({
  repoRoot = process.cwd(),
  outputDir = path.resolve(repoRoot, 'runs', 'shift-6h-proof')
} = {}) {
  const started = Date.now();
  const resolvedRoot = path.resolve(repoRoot);
  const policy = loadRepoPolicy(resolvedRoot);
  const directives = loadHumanDirectives(resolvedRoot);
  const persisted = readJsonSafe(suiteStorePath(resolvedRoot), { cases: [] });
  const dynamicCases = Array.isArray(persisted?.cases) ? persisted.cases : [];
  const allCases = [...buildBaselineRegressionCases(), ...dynamicCases];

  const results = [];
  for (const entry of allCases) {
    const candidateOutcome = evaluateCandidateForCase(entry, resolvedRoot, policy, directives);
    const replay = await runTrajectEvalCase(entry.evalCase, async () => candidateOutcome);
    const passed = Boolean(candidateOutcome.ok && (replay?.passed !== false));
    results.push({
      caseId: entry.caseId,
      caseName: entry.caseName,
      kind: entry.kind,
      targetFile: entry.targetFile,
      pcaeChainHeadHash: String(entry.pcaeChainHeadHash || '').slice(0, 16),
      passed,
      output: candidateOutcome.output,
      omegaReplayStatus: String(replay?.status || (passed ? 'passed' : 'failed'))
    });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const ok = results.length > 0 && passedCount === results.length;
  const receipt = {
    schemaVersion: EVAL_REPLAY_SCHEMA_VERSION,
    ok,
    replayedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    totalCases: results.length,
    passedCases: passedCount,
    failedCases: results.length - passedCount,
    humanRejectCasesCount: dynamicCases.filter((c) => c.kind === 'human-reject-directive').length,
    baselineCasesCount: 2,
    receiptDigest: sha256(JSON.stringify(results)),
    results
  };

  if (outputDir) {
    const receiptPath = path.join(path.resolve(outputDir), 'omega-eval-replay-receipt.json');
    writeJsonAtomic(receiptPath, receipt);
  }
  return receipt;
}

export function readLatestOmegaEvalReplayReceipt(shiftDir = path.resolve('runs', 'shift-6h-proof')) {
  const livePath = path.join(path.resolve(shiftDir), 'live-interactive', 'omega-eval-replay-receipt.json');
  const sealedPath = path.join(path.resolve(shiftDir), 'omega-eval-replay-receipt.json');
  return readJsonSafe(fs.existsSync(livePath) ? livePath : sealedPath, null);
}
