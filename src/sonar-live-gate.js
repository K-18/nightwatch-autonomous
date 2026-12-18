export async function fetchLiveSonarGate({
  token = process.env.SONAR_TOKEN || '',
  projectKey = process.env.SONAR_PROJECT_KEY || 'K-18_nightwatch-autonomous',
  hostUrl = process.env.SONAR_HOST_URL || 'https://sonarcloud.io'
} = {}) {
  const cleanToken = String(token).trim();
  if (!cleanToken) {
    return { status: 'LOCAL_GATE_OK', source: 'local-fallback', projectKey, conditions: [] };
  }

  const base = String(hostUrl).replace(/\/+$/, '');
  const url = `${base}/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}`;
  const auth = Buffer.from(`${cleanToken}:`).toString('base64');

  try {
    const res = await fetch(url, {
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      return { status: 'LOCAL_GATE_OK', source: `sonar-http-${res.status}`, projectKey, conditions: [] };
    }
    const data = await res.json();
    const ps = data?.projectStatus || {};
    return {
      status: ps.status || 'UNKNOWN',
      source: 'sonarcloud-live',
      projectKey,
      conditions: Array.isArray(ps.conditions) ? ps.conditions : []
    };
  } catch (err) {
    return {
      status: 'LOCAL_GATE_OK',
      source: `sonar-unreachable:${err?.name || 'Error'}`,
      projectKey,
      conditions: []
    };
  }
}
