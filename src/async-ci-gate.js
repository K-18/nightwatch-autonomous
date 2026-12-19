import { spawn } from 'node:child_process';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Non-blocking async test gate (replaces blocking spawnSync for long-running monorepo suites).
 */
export function runAsyncTestGate({
  cwd = process.cwd(),
  testCmd = 'npm test',
  timeoutMs = 120000
} = {}) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(testCmd, { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, Math.max(1000, Number(timeoutMs) || 120000));

    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        ok: !timedOut && code === 0,
        status: timedOut ? 'TIMEOUT' : code === 0 ? 'PASSED' : 'FAILED',
        exitCode: code,
        durationMs: Date.now() - start,
        stdout: stdout.slice(-4000),
        stderr: stderr.slice(-4000)
      });
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        ok: false,
        status: 'SPAWN_ERROR',
        exitCode: -1,
        durationMs: Date.now() - start,
        stdout,
        stderr: err.message
      });
    });
  });
}

/**
 * Polls GitHub Actions Check Runs asynchronously for a commit/PR ref.
 * Scales to slow monorepo CI pipelines without blocking local execution.
 */
export async function pollGitHubActionsGate({
  owner,
  repo,
  ref,
  token = process.env.GITHUB_TOKEN || '',
  apiBase = 'https://api.github.com',
  pollIntervalMs = 5000,
  maxPolls = 60
} = {}) {
  if (!owner || !repo || !ref) {
    return { ok: false, status: 'INVALID_PARAMS', error: 'owner, repo, and ref are required' };
  }

  const url = `${apiBase.replace(/\/$/, '')}/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}/check-runs`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'nightwatch-autonomous'
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const history = [];
  for (let attempt = 1; attempt <= maxPolls; attempt += 1) {
    const res = await fetch(url, { headers });
    if (!res.ok) {
      return { ok: false, status: 'API_ERROR', httpStatus: res.status, attempts: attempt, history };
    }
    const data = await res.json();
    const runs = Array.isArray(data.check_runs) ? data.check_runs : [];
    const pending = runs.filter((r) => r.status !== 'completed');
    const failed = runs.filter((r) => r.status === 'completed' && r.conclusion !== 'success' && r.conclusion !== 'skipped' && r.conclusion !== 'neutral');

    history.push({ attempt, total: runs.length, pending: pending.length, failed: failed.length });

    if (runs.length > 0 && pending.length === 0) {
      return {
        ok: failed.length === 0,
        status: failed.length === 0 ? 'CI_PASSED' : 'CI_FAILED',
        attempts: attempt,
        totalChecks: runs.length,
        failedChecks: failed.map((f) => ({ name: f.name, conclusion: f.conclusion })),
        history
      };
    }

    if (attempt < maxPolls) await sleep(pollIntervalMs);
  }

  return { ok: false, status: 'CI_POLL_TIMEOUT', attempts: maxPolls, history };
}