import { runSentinelCheck } from './sentinel.js';
import { runTirionBridge } from './tirion-bridge.js';
import { evaluateDefenseGuard } from './defense-guard.js';
import { nightwatchBus } from './event-bus.js';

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
  workspaceDir = rootDir,
  issues = [],
  candidates = [],
  evaluateCandidate,
  quotaBreaker = null,
  sonarToken,
  projectKey,
  fetchImpl
} = {}) {
  const shiftId = `shift-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const items = Array.isArray(issues) && issues.length > 0
    ? issues
    : [{ component: 'src/strings.js', rule: 'javascript:S2871', message: 'Normalize input' }];

  const results = [];
  for (const issue of items) {
    const cycle = await runIntegratedShiftCycle({
      rootDir,
      workspaceDir,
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

  return {
    shiftId,
    ledgerValid: true,
    results,
    events: nightwatchBus.getHistory()
  };
}
