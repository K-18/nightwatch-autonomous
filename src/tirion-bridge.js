import { racePatchCandidates, writeTargetedRegressionTest } from './patcher.js';
import { runWithWallClockTimeout, DEFAULT_WALL_CLOCK_TIMEOUT_MS } from './timeout-guard.js';

export async function runTirionBridge({
  workspaceDir,
  issue,
  memory = null,
  candidates = [],
  evaluateCandidate,
  timeoutMs = DEFAULT_WALL_CLOCK_TIMEOUT_MS
}) {
  const regression = writeTargetedRegressionTest({ workspaceDir, issue });
  const raceResult = await runWithWallClockTimeout(
    async ({ signal }) => racePatchCandidates({
      issue,
      candidates,
      memory,
      evaluateCandidate: (cand, ctx) => evaluateCandidate(cand, { ...ctx, signal })
    }),
    { timeoutMs, label: `tirion-patch-race:${issue?.rule || 'issue'}` }
  );

  if (raceResult.timedOut) {
    return {
      timedOut: true,
      regressionTestPath: regression.testFilePath,
      winner: null,
      error: raceResult.error
    };
  }

  return {
    timedOut: false,
    regressionTestPath: regression.testFilePath,
    ...raceResult.value
  };
}
