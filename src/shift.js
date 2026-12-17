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
