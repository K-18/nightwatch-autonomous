const DEFAULT_SERVER_URL = 'https://sonarcloud.io';
const DEFAULT_TIMEOUT_MS = 4 * 60 * 1000; // 4-minute hard wall-clock timeout
const DEFAULT_POLL_INTERVAL_MS = 2000;

function resolveConfig(firstArg, secondArg) {
  const options = typeof firstArg === 'string'
    ? { ...(secondArg || {}), projectKey: firstArg }
    : (firstArg || {});

  return {
    token: options.token ?? process.env.SONAR_TOKEN ?? '',
    projectKey: options.projectKey ?? process.env.SONAR_PROJECT_KEY ?? '',
    branch: options.branch ?? '',
    serverUrl: stripTrailingSlashes(options.serverUrl || process.env.SONAR_HOST_URL || DEFAULT_SERVER_URL),
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    pollIntervalMs: options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
    fetchImpl: options.fetchImpl || globalThis.fetch
  };
}

function buildAuthHeaders(token) {
  return {
    Authorization: 'Basic ' + Buffer.from(`${token}:`).toString('base64'),
    Accept: 'application/json'
  };
}

export async function fetchWithTimeout(url, fetchOptions = {}, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = globalThis.fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`SonarQube request timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    return await fetchImpl(url, { ...fetchOptions, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSonarIssues(firstArg = {}, secondArg = {}) {
  const { token, projectKey, serverUrl, timeoutMs, fetchImpl } = resolveConfig(firstArg, secondArg);

  if (!token || !projectKey) {
    return {
      connected: false,
      issues: [],
      hotspots: [],
      total: 0,
      message: 'SonarQube dry-run mode: SONAR_TOKEN or SONAR_PROJECT_KEY not configured.'
    };
  }

  const url = `${serverUrl}/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&statuses=OPEN,CONFIRMED,REOPENED&ps=50`;
  try {
    const response = await fetchWithTimeout(url, { method: 'GET', headers: buildAuthHeaders(token) }, timeoutMs, fetchImpl);
    if (!response.ok) {
      return {
        connected: false,
        issues: [],
        hotspots: [],
        total: 0,
        message: `SonarQube API error: HTTP ${response.status} ${response.statusText}`
      };
    }

    const data = await response.json();
    return {
      connected: true,
      issues: data.issues || [],
      hotspots: data.hotspots || [],
      total: data.total || 0,
      message: `Successfully fetched ${data.issues?.length || 0} issues from SonarQube Cloud.`
    };
  } catch (err) {
    return {
      connected: false,
      issues: [],
      hotspots: [],
      total: 0,
      message: `SonarQube connection failed: ${err.message}`
    };
  }
}

export async function pollComputeEngineTask(taskId, options = {}) {
  const { token, serverUrl, timeoutMs, pollIntervalMs, fetchImpl } = resolveConfig(options);
  if (!token || !taskId) {
    return { completed: false, status: 'SKIPPED', message: 'Missing SONAR_TOKEN or taskId for /api/ce/task polling.' };
  }

  const deadline = Date.now() + timeoutMs;
  const url = `${serverUrl}/api/ce/task?id=${encodeURIComponent(taskId)}`;

  while (Date.now() < deadline) {
    const remainingMs = Math.max(100, deadline - Date.now());
    try {
      const response = await fetchWithTimeout(url, { method: 'GET', headers: buildAuthHeaders(token) }, remainingMs, fetchImpl);
      if (!response.ok) {
        return { completed: false, status: 'ERROR', message: `CE task API error: HTTP ${response.status}` };
      }

      const data = await response.json();
      const status = data?.task?.status || 'UNKNOWN';
      if (status === 'SUCCESS' || status === 'FAILED' || status === 'CANCELED') {
        return {
          completed: status === 'SUCCESS',
          status,
          analysisId: data?.task?.analysisId || null,
          message: `Compute Engine task ${taskId} finished with status ${status}.`
        };
      }
    } catch (err) {
      return { completed: false, status: 'TIMEOUT', message: `CE task polling aborted: ${err.message}` };
    }

    const sleepMs = Math.min(pollIntervalMs, Math.max(0, deadline - Date.now()));
    if (sleepMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, sleepMs));
    }
  }

  return { completed: false, status: 'TIMEOUT', message: `CE task ${taskId} timed out after ${timeoutMs}ms.` };
}

export async function fetchQualityGateStatus(options = {}) {
  const { token, projectKey, branch, serverUrl, timeoutMs, fetchImpl } = resolveConfig(options);
  if (!token || !projectKey) {
    return {
      connected: false,
      passed: false,
      status: 'DRY_RUN',
      conditions: [],
      message: 'Quality Gate skipped (dry-run: SONAR_TOKEN or SONAR_PROJECT_KEY unset).'
    };
  }

  const branchQuery = branch ? `&branch=${encodeURIComponent(branch)}` : '';
  const url = `${serverUrl}/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}${branchQuery}`;

  try {
    const response = await fetchWithTimeout(url, { method: 'GET', headers: buildAuthHeaders(token) }, timeoutMs, fetchImpl);
    if (!response.ok) {
      return { connected: false, passed: false, status: 'ERROR', conditions: [], message: `Quality Gate HTTP ${response.status}` };
    }

    const data = await response.json();
    const status = data?.projectStatus?.status || 'ERROR';
    const conditions = data?.projectStatus?.conditions || [];
    return {
      connected: true,
      passed: status === 'OK',
      status,
      conditions,
      message: `SonarQube Quality Gate status: ${status}`
    };
  } catch (err) {
    return { connected: false, passed: false, status: 'ERROR', conditions: [], message: `Quality Gate check failed: ${err.message}` };
  }
}

export async function verifyQualityGateForMerge(options = {}) {
  const { taskId } = options;
  let ceResult = null;

  if (taskId) {
    ceResult = await pollComputeEngineTask(taskId, options);
    if (!ceResult.completed) {
      return {
        allowedToMerge: false,
        ceResult,
        gateResult: null,
        reason: `Merge blocked: Compute Engine task ${taskId} did not succeed (${ceResult.status}).`
      };
    }
  }

  const gateResult = await fetchQualityGateStatus(options);
  const allowedToMerge = gateResult.connected && gateResult.passed;
  return {
    allowedToMerge,
    ceResult,
    gateResult,
    reason: allowedToMerge
      ? 'Merge allowed: SonarQube Quality Gate passed (OK).'
      : `Merge blocked: ${gateResult.message}`
  };
}

function stripTrailingSlashes(value) {
  const text = String(value || '');
  let end = text.length;
  while (end > 0 && text[end - 1] === '/') end -= 1;
  return text.slice(0, end);
}
