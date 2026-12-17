import { fetchSonarIssues, verifyQualityGateForMerge } from './sonarqube.js';
import { runFlakeDetector } from './triage.js';
import { analyzeBlastRadiusFromGraph } from './dep-graph.js';

export async function runSentinelCheck({
  rootDir = process.cwd(),
  targetFile = 'src/strings.js',
  quotaBreaker = null,
  sonarToken,
  projectKey,
  taskId,
  flakeRunner = null,
  fetchImpl
}) {
  const quotaStatus = quotaBreaker && typeof quotaBreaker.getStatus === 'function'
    ? quotaBreaker.getStatus()
    : { maintenanceMode: false };

  const flakeReport = typeof flakeRunner === 'function'
    ? await runFlakeDetector({ testId: targetFile, runOnce: flakeRunner })
    : { testId: targetFile, status: 'PASSED', quarantined: false };

  const graphImpact = analyzeBlastRadiusFromGraph(rootDir, targetFile);
  const sonar = await fetchSonarIssues({ token: sonarToken, projectKey, fetchImpl });

  let gate = null;
  if (taskId || projectKey) {
    gate = await verifyQualityGateForMerge({ taskId, projectKey, token: sonarToken, fetchImpl });
  }

  return {
    maintenanceMode: Boolean(quotaStatus.maintenanceMode),
    flakeReport,
    graphImpact,
    sonar,
    gate
  };
}
