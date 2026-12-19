import { recordOmegaMemoryLesson } from './omega-runtime.js';

/**
 * Evaluates SonarCloud's PR-specific Quality Gate.
 * Returns verdict SAFE_READY only when gate status === 'OK'.
 */
export async function evaluatePullRequestGate({
  projectKey = process.env.SONAR_PROJECT_KEY || '',
  pullRequest = '',
  token = process.env.SONAR_TOKEN || '',
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!projectKey || !pullRequest || !token || typeof fetchImpl !== 'function') {
    return {
      ok: false,
      status: 'UNAVAILABLE',
      verdict: 'HUMAN_REVIEW',
      reason: 'missing_sonar_pr_gate_credentials',
    };
  }

  const url =
    `https://sonarcloud.io/api/qualitygates/project_status` +
    `?projectKey=${encodeURIComponent(projectKey)}` +
    `&pullRequest=${encodeURIComponent(String(pullRequest))}`;

  const res = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    return {
      ok: false,
      status: `HTTP_${res.status}`,
      verdict: 'HUMAN_REVIEW',
      reason: 'sonar_pr_gate_http_error',
    };
  }

  const body = await res.json();
  const gateStatus = body?.projectStatus?.status || 'UNKNOWN';
  const ok = gateStatus === 'OK';
  return {
    ok,
    status: gateStatus,
    verdict: ok ? 'SAFE_READY' : 'HUMAN_REVIEW',
    conditions: Array.isArray(body?.projectStatus?.conditions)
      ? body.projectStatus.conditions
      : [],
  };
}

/**
 * Handles PR gate failure by triggering rollback and teaching Omega memory
 * so Nightwatch does not repeat the same failing patch.
 */
export async function handlePrGateOutcome({
  gateResult,
  memoryPath,
  targetFile,
  rule,
  onRollback,
} = {}) {
  if (gateResult?.ok) {
    return { action: 'KEEP_PR', verdict: 'SAFE_READY', rolledBack: false };
  }

  let rolledBack = false;
  if (typeof onRollback === 'function') {
    await onRollback(gateResult);
    rolledBack = true;
  }

  if (memoryPath && targetFile && rule) {
    recordOmegaMemoryLesson(memoryPath, {
      targetFile,
      rule,
      outcome: 'REVERTED',
      summary: `SonarCloud PR gate failed (${gateResult?.status || 'ERROR'}); auto-rolled back`,
    });
  }

  return {
    action: 'ROLLBACK_AND_LEARN',
    verdict: 'HUMAN_REVIEW',
    rolledBack,
  };
}