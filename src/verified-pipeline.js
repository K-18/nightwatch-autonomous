import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { auditRepoTrustBoundaries, enforceBlastRadiusBudget, rollbackWorktreeOrBranch } from './worktree-guard.js';
import { filterActiveMemories } from './memory-hygiene.js';
import { createRunManifest, recordToolCall, finalizeRunManifest } from './audit-manifest.js';
import { evaluateDefenseGuard } from './defense-guard.js';
import { analyzeBlastRadiusFromGraph } from './dep-graph.js';
import { runWithWallClockTimeout, DEFAULT_WALL_CLOCK_TIMEOUT_MS } from './timeout-guard.js';
import { parseNightWatchCliArgs } from './cli.js';

export function classifyFailureKind(errorOrText = '') {
  const msg = String(errorOrText?.message || errorOrText || '').toLowerCase();
  if (/resource_exhausted|quota|429|rate.?limit/.test(msg)) return 'QUOTA_EXHAUSTED';
  if (/timeout|timed out|wall_clock_timeout|aborted/.test(msg)) return 'TIMEOUT';
  if (/flaky|intermittent/.test(msg)) return 'FLAKY_TEST';
  if (/protected path|escapes workspace|blocked high-risk|circuit breaker/.test(msg)) return 'GUARD_BLOCKED';
  if (/enoent|eacces|not a git repository|missing/.test(msg)) return 'ENV_ERROR';
  return 'TEST_FAILURE';
}

export function selectTargetedTests(rootDir, changedFiles = []) {
  const absRoot = resolve(rootDir);
  if (!existsSync(absRoot)) return [];

  const stems = new Set(
    changedFiles.map((f) => basename(String(f)).replace(/\.(m|c)?[jt]sx?$/, '').toLowerCase()).filter(Boolean)
  );
  const matches = [];

  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      if (entry === 'node_modules' || entry === '.git') continue;
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (/\.test\.[mc]?[jt]sx?$/.test(entry)) {
        const rel = relative(absRoot, full).replace(/\\/g, '/');
        const lower = entry.toLowerCase();
        if (stems.size === 0 || [...stems].some((s) => lower.includes(s))) {
          matches.push(rel);
        }
      }
    }
  };

  walk(absRoot);
  return matches;
}

export function computeRiskAssessment({
  graphImpact = { fanIn: 0, transitiveDependents: 0 },
  diffLines = 0,
  flakeStatus = 'PASSED',
  budgetResult = { withinBudget: true, violations: [] }
}) {
  let score = 0;
  const factors = [];

  const fanIn = Number(graphImpact?.fanIn || 0);
  const transitive = Number(graphImpact?.transitiveDependents || 0);
  if (fanIn > 0) {
    const pts = Math.min(35, fanIn * 10);
    score += pts;
    factors.push(`fanIn=${fanIn} (+${pts})`);
  }
  if (transitive > 0) {
    const pts = Math.min(25, transitive * 5);
    score += pts;
    factors.push(`transitiveDependents=${transitive} (+${pts})`);
  }
  if (Number(diffLines) > 40) {
    score += 15;
    factors.push(`diffLines=${diffLines} (+15)`);
  }
  if (flakeStatus === 'FLAKY_TEST') {
    score += 15;
    factors.push('flakeStatus=FLAKY_TEST (+15)');
  }
  if (!budgetResult.withinBudget) {
    score += 30;
    factors.push('budgetExceeded (+30)');
  }

  const boundedScore = Math.min(100, score);
  const verdict = boundedScore >= 40 || !budgetResult.withinBudget ? 'HUMAN_REVIEW' : 'SAFE_READY';

  return {
    score: boundedScore,
    verdict,
    factors
  };
}

export async function runFoolproofShiftStep({
  argv = [],
  rootDir = process.cwd(),
  workspaceDir = rootDir,
  targetFile = 'src/strings.js',
  diffText = '',
  diffLines = 0,
  memories = [],
  currentFileDigests = {},
  consecutiveFailures = 0,
  timeoutMs = DEFAULT_WALL_CLOCK_TIMEOUT_MS,
  executePatchFn = async () => ({ ok: true, summary: 'patch verified' }),
  rollbackFn = null
} = {}) {
  const cli = parseNightWatchCliArgs(argv);
  const effectiveTarget = cli.target || targetFile;
  const dryRun = argv.includes('--dry-run') ? true : cli.dryRun;
  const manifest = createRunManifest({
    shiftId: `foolproof-${Date.now()}`,
    workspaceDir,
    dryRun
  });

  const t0 = Date.now();
  const trust = auditRepoTrustBoundaries(workspaceDir);
  recordToolCall(manifest, {
    tool: 'trust-audit',
    command: 'auditRepoTrustBoundaries',
    exitCode: trust.trusted ? 0 : 1,
    durationMs: Date.now() - t0,
    outputSummary: trust.trusted ? 'trusted' : trust.findings.join('; ')
  });

  const memoryState = filterActiveMemories(memories, { currentFileDigests });
  const targetedTests = selectTargetedTests(rootDir, [effectiveTarget]);

  let graphImpact = { fanIn: 0, fanOut: 0, transitiveDependents: [], requiresHumanReview: false };
  try {
    graphImpact = analyzeBlastRadiusFromGraph(rootDir, effectiveTarget);
  } catch {
    graphImpact = { fanIn: 0, fanOut: 0, transitiveDependents: [], requiresHumanReview: false };
  }

  const budget = enforceBlastRadiusBudget({
    filesChanged: 1,
    diffLines,
    transitiveDependents: graphImpact.transitiveDependents.length
  });

  const defense = evaluateDefenseGuard({
    rootDir: workspaceDir,
    touchedFiles: [effectiveTarget],
    diffText,
    consecutiveFailures
  });

  const risk = computeRiskAssessment({
    graphImpact,
    diffLines,
    budgetResult: budget
  });

  if (!trust.trusted || !defense.allowed) {
    const failureKind = classifyFailureKind(
      !trust.trusted ? trust.findings.join('; ') : defense.reasons.join('; ')
    );
    const finalized = finalizeRunManifest(manifest);
    return {
      status: 'BLOCKED',
      failureKind,
      risk,
      trust,
      budget,
      defense,
      targetedTests,
      activeMemories: memoryState.active,
      prunedMemories: memoryState.pruned,
      rollback: null,
      manifest: finalized
    };
  }

  const t1 = Date.now();
  const execOutcome = await runWithWallClockTimeout(
    async ({ signal }) => executePatchFn({
      targetFile: effectiveTarget,
      targetedTests,
      activeMemories: memoryState.active,
      signal
    }),
    { timeoutMs, label: `foolproof-step:${effectiveTarget}` }
  );

  if (execOutcome.timedOut) {
    recordToolCall(manifest, {
      tool: 'patch-step',
      command: effectiveTarget,
      exitCode: 124,
      durationMs: Date.now() - t1,
      outputSummary: execOutcome.error
    });
    let rollback = null;
    if (typeof rollbackFn === 'function') {
      rollback = await rollbackFn({ targetFile: effectiveTarget, reason: 'WALL_CLOCK_TIMEOUT' });
    }
    return {
      status: 'ROLLED_BACK',
      failureKind: 'TIMEOUT',
      risk,
      trust,
      budget,
      defense,
      targetedTests,
      activeMemories: memoryState.active,
      prunedMemories: memoryState.pruned,
      rollback,
      manifest: finalizeRunManifest(manifest)
    };
  }

  recordToolCall(manifest, {
    tool: 'patch-step',
    command: effectiveTarget,
    exitCode: 0,
    durationMs: Date.now() - t1,
    outputSummary: execOutcome.value?.summary || 'completed'
  });

  return {
    status: 'COMPLETED',
    failureKind: null,
    risk,
    trust,
    budget,
    defense,
    targetedTests,
    activeMemories: memoryState.active,
    prunedMemories: memoryState.pruned,
    rollback: null,
    result: execOutcome.value,
    manifest: finalizeRunManifest(manifest)
  };
}

export { rollbackWorktreeOrBranch };
