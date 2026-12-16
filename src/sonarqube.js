/**
 * Fetches open issues and hotspots for SONAR_PROJECT_KEY from SonarQube Cloud API.
 * Provides graceful offline / missing-token fallback.
 */
export async function fetchSonarIssues(options = {}) {
  const token = options.token || process.env.SONAR_TOKEN;
  const projectKey = options.projectKey || process.env.SONAR_PROJECT_KEY;
  const org = options.org || process.env.SONAR_ORG || 'sonarcloud';

  if (!token || token === 'your_sonar_token_here' || !projectKey) {
    return {
      connected: false,
      issues: [],
      hotspots: [],
      message: 'SonarQube token or project key not configured; operating in offline fallback mode.'
    };
  }

  const serverUrl = options.serverUrl || 'https://sonarcloud.io';
  const url = `${serverUrl}/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&statuses=OPEN,CONFIRMED,REOPENED&ps=50`;

  try {
    const authHeader = 'Basic ' + Buffer.from(`${token}:`).toString('base64');
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': authHeader,
        'Accept': 'application/json'
      }
    });

    if (!response.ok) {
      return {
        connected: false,
        issues: [],
        hotspots: [],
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
      message: `SonarQube connection failed: ${err.message}`
    };
  }
}
