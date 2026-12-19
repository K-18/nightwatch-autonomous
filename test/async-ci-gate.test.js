import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { runAsyncTestGate, pollGitHubActionsGate } from '../src/async-ci-gate.js';

test('runAsyncTestGate runs non-blocking local test command', async () => {
  const res = await runAsyncTestGate({
    cwd: process.cwd(),
    testCmd: 'node -e "console.log(\'async-ok\')"',
    timeoutMs: 10000
  });
  assert.equal(res.ok, true);
  assert.equal(res.status, 'PASSED');
  assert.match(res.stdout, /async-ok/);
});

test('pollGitHubActionsGate polls queued -> in_progress -> completed/success asynchronously', async () => {
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (hits === 1) {
      res.end(JSON.stringify({ check_runs: [{ name: 'monorepo-ci', status: 'in_progress', conclusion: null }] }));
    } else {
      res.end(JSON.stringify({ check_runs: [{ name: 'monorepo-ci', status: 'completed', conclusion: 'success' }] }));
    }
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();

  try {
    const result = await pollGitHubActionsGate({
      owner: 'K-18',
      repo: 'nightwatch-autonomous',
      ref: 'main',
      apiBase: `http://127.0.0.1:${port}`,
      pollIntervalMs: 50,
      maxPolls: 5
    });
    assert.equal(result.ok, true);
    assert.equal(result.status, 'CI_PASSED');
    assert.equal(result.attempts, 2);
  } finally {
    server.close();
  }
});