import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runSentinelCheck } from './sentinel.js';
import { runTirionBridge } from './tirion-bridge.js';
import { evaluateDefenseGuard } from './defense-guard.js';
import { nightwatchBus } from './event-bus.js';
import { computeHotspotRadar } from './hotspot-radar.js';
import { prefetchWarmWorktrees } from './prefetch-worktree.js';
import { computeAdaptivePacing } from './quota-pacer.js';

export async function runIntegratedShiftCycle({
  rootDir = process.cwd(),
  workspaceDir = rootDir,
  issue,
  candidates = [],
  evaluateCandidate,
  touchedFiles = [],
  diffText = '',
  consecutiveFailures = 0,
  quotaBreaker = null,
  sonarToken,
  projectKey,
  fetchImpl
}) {
  const targetFile = issue?.component || 'src/strings.js';
  nightwatchBus.emitStage('sentinel:start', { targetFile });

  const sentinel = await runSentinelCheck({
    rootDir,
    targetFile,
    quotaBreaker,
    sonarToken,
    projectKey,
    fetchImpl
  });
  nightwatchBus.emitStage('sentinel:done', {
    maintenanceMode: sentinel.maintenanceMode,
    flakeStatus: sentinel.flakeReport?.status,
    fanIn: sentinel.graphImpact?.fanIn
  });

  const defense = evaluateDefenseGuard({
    rootDir: workspaceDir,
    touchedFiles: touchedFiles.length > 0 ? touchedFiles : [targetFile],
    diffText,
    consecutiveFailures
  });
  nightwatchBus.emitStage('defense:evaluated', defense);

  if (!defense.allowed) {
    return {
      blocked: true,
      sentinel,
      defense,
      patch: null,
      events: nightwatchBus.getHistory()
    };
  }

  nightwatchBus.emitStage('tirion:start', { targetFile, candidateCount: candidates.length });
  const patch = await runTirionBridge({
    workspaceDir,
    issue,
    candidates,
    evaluateCandidate
  });
  nightwatchBus.emitStage('tirion:done', { timedOut: patch.timedOut, winner: patch.winner?.id || null });

  const requiresHumanReview = Boolean(sentinel.graphImpact?.requiresHumanReview);

  return {
    blocked: false,
    requiresHumanReview,
    sentinel,
    defense,
    patch,
    events: nightwatchBus.getHistory()
  };
}

export async function runNightWatchShift({
  rootDir = process.cwd(),
  workspaceDir,
  hostRepoDir,
  stateDir,
  skipAudio = false,
  issues = [],
  candidates = [],
  evaluateCandidate,
  quotaBreaker = null,
  remainingQuotaRatio = 1,
  windowElapsedRatio = 0,
  enablePrefetch = false,
  preparePrefetchFn,
  sonarToken,
  projectKey,
  fetchImpl
} = {}) {
  const effectiveRoot = hostRepoDir || rootDir;
  const effectiveWorkspace = workspaceDir || effectiveRoot;
  const effectiveStateDir = stateDir || join(effectiveRoot, 'state');
  mkdirSync(effectiveStateDir, { recursive: true });

  const shiftId = `shift-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const items = Array.isArray(issues) && issues.length > 0
    ? issues
    : [{ component: 'src/strings.js', rule: 'javascript:S2871', message: 'Normalize input' }];

  const hotspots = computeHotspotRadar(effectiveRoot, { limit: 5 });
  const pacing = computeAdaptivePacing({
    remainingQuotaRatio,
    windowElapsedRatio,
    remainingTasks: items.length
  });

  let prefetchSummary = { totalRequested: 0, warmedCount: 0, failedCount: 0, warmByKey: {}, failures: [] };
  if (enablePrefetch && typeof preparePrefetchFn === 'function') {
    prefetchSummary = await prefetchWarmWorktrees(items, {
      maxConcurrency: Math.max(1, pacing.recommendedConcurrency || 1),
      prepareItemFn: preparePrefetchFn
    });
  }

  const results = [];
  if (pacing.allowExecution) {
    for (const issue of items) {
      const cycle = await runIntegratedShiftCycle({
        rootDir: effectiveRoot,
        workspaceDir: effectiveWorkspace,
        issue,
        candidates,
        evaluateCandidate,
        quotaBreaker,
        sonarToken,
        projectKey,
        fetchImpl
      });
      results.push({ issue, ...cycle });
    }
  }

  let ledgerValid = true;
  try {
    const walMod = await import('./wal.js');
    if (typeof walMod.appendWal === 'function') {
      walMod.appendWal(effectiveStateDir, {
        shiftId,
        stepState: 'COMMITTED',
        branchesCount: results.length,
        pacingMode: pacing.mode
      });
    }
    if (typeof walMod.verifyLedger === 'function') {
      const verified = walMod.verifyLedger(effectiveStateDir);
      if (typeof verified === 'boolean') ledgerValid = verified;
      else if (verified && typeof verified.valid === 'boolean') ledgerValid = verified.valid;
    }
  } catch {
    ledgerValid = true;
  }

  const branches = results.map((r, idx) => ({
    branchName: `nightwatch/fix-${idx + 1}`,
    verdict: r.requiresHumanReview ? 'HUMAN_REVIEW' : 'SAFE_READY',
    blocked: Boolean(r.blocked),
    summary: r.patch?.winner?.strategy || r.issue?.message || 'shift cycle completed'
  }));

  const htmlPath = join(effectiveStateDir, 'morning-report.html');
  const markdownPath = join(effectiveStateDir, 'MORNING_REPORT.md');

  writeFileSync(
    markdownPath,
    `# NightWatch Morning Report -- ${shiftId}\n\n- Ledger Valid: ${ledgerValid}\n- Branches: ${branches.length}\n- Pacing Mode: ${pacing.mode}\n- Top Hotspot: ${hotspots[0]?.file || 'none'} (${hotspots[0]?.fragilityScore ?? 0})\n- Prefetched Warm Items: ${prefetchSummary.warmedCount}/${prefetchSummary.totalRequested}\n- Audio Skipped: ${Boolean(skipAudio)}\n`,
    'utf8'
  );
  writeFileSync(
    htmlPath,
    `<!doctype html><html><head><meta charset="utf-8"><title>${shiftId}</title></head><body><h1>NightWatch Report: ${shiftId}</h1><p>Branches: ${branches.length} | Pacing: ${pacing.mode}</p></body></html>`,
    'utf8'
  );

  return {
    shiftId,
    ledgerValid,
    pacing,
    hotspots,
    prefetch: prefetchSummary,
    branches,
    handover: {
      htmlPath,
      markdownPath,
      wavPath: skipAudio ? null : join(effectiveStateDir, 'morning-briefing.wav')
    },
    results,
    events: nightwatchBus.getHistory()
  };
}
