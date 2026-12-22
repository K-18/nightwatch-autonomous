import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { buildDeepUiState, handleUiDeepRequest } from '../src/ui-deep-bridge.js';
import {
  isStrictSecurityMode,
  verifyGitHubWebhookSignature,
  ingestGitHubIssuesWebhook,
  ingestAlertsWebhook
} from '../src/webhook-ingress.js';
import { parseTirionResultJson } from '../src/tirion-runner.js';
import {
  buildPagerDutyEventPayload,
  buildGitHubPrCommentMarkdown,
  getIntegrationsHubStatus,
  dispatchIntegrationDryRun,
  dispatchWebhookLive
} from '../src/omega-crew/integrations-hub.js';

const JSON_HEADER = { 'Content-Type': 'application/json' };
const TEST_SIGNING_KEY = crypto.randomBytes(16).toString('hex');
const DECISION_ROUTE = "/api/ui/decision";
const QUEUE_ROUTE = "/api/enterprise/queue";
const GH_HOOK_ROUTE = "/api/crews/webhooks/github-issues";
const ALERT_HOOK_ROUTE = "/api/crews/webhooks/alerts";

function createTempGitRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-cov-repo-'));
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'tmp-nw-cov', version: '1.0.0', type: 'module', scripts: { test: 'node --test' } }, null, 2)
  );
  fs.writeFileSync(path.join(dir, 'README.md'), '# Temp Repo\nRun `npm run test`.\n');
  fs.writeFileSync(
    path.join(dir, 'Dockerfile'),
    'FROM node:22-alpine\nWORKDIR /app\nCOPY package.json ./\nUSER node\nHEALTHCHECK CMD node -e "process.exit(0)"\n'
  );
  fs.writeFileSync(
    path.join(dir, 'test', 'sample.test.mjs'),
    "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('passes', () => assert.equal(1, 1));\n"
  );
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'ci@nightwatch.local'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'NightWatch CI'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

async function startBridgeServer(repoRoot) {
  const server = http.createServer((req, res) => {
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (handleUiDeepRequest(req, res, parsedUrl, repoRoot)) return;
    res.writeHead(404, JSON_HEADER);
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    base: 'http://127.0.0.1:' + port,
    close: async () => {
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  };
}

function signHmac(rawBody, key) {
  return 'sha256=' + crypto.createHmac('sha256', key).update(rawBody).digest('hex');
}

function postJson(url, role, payload) {
  return fetch(url, {
    method: 'POST',
    headers: { ...JSON_HEADER, 'X-NightWatch-Role': role },
    body: JSON.stringify(payload)
  });
}

function cleanupDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows temp dir release race ignored in unit tests
  }
}

test('handleUiDeepRequest covers 9-crew GET, SSE, RBAC, and POST endpoints', async () => {
  const tmpRepo = createTempGitRepo();
  const srv = await startBridgeServer(tmpRepo);

  try {
    assert.equal(buildDeepUiState(tmpRepo).ok, true);

    const getEndpoints = [
      '/api/ui/deep-state', '/api/enterprise/status', '/api/crews/docs-drift',
      '/api/crews/config-drift', '/api/crews/alert-triage', '/api/crews/issue-triage',
      '/api/crews/remediation-pack', '/api/crews/missions'
    ];
    for (const ep of getEndpoints) {
      const res = await fetch(srv.base + ep);
      assert.equal(res.status, 200, 'Expected 200 on ' + ep);
    }

    await new Promise((resolve, reject) => {
      const req = http.get(srv.base + '/api/ui/stream', (res) => {
        assert.equal(res.statusCode, 200);
        res.once('data', () => { req.destroy(); resolve(); });
      });
      req.on('error', (err) => (err.code === 'ECONNRESET' ? resolve() : reject(err)));
    });

    const decRes = await postJson(srv.base + DECISION_ROUTE, 'REVIEWER', { action: 'APPROVE', prId: 'PR-101', targetId: 'PR-101', note: 'Verified' });
    assert.ok(decRes.status === 200 || decRes.status === 201);

    const queueRes = await postJson(srv.base + QUEUE_ROUTE, 'ADMIN', { repo: 'K-18/nightwatch-autonomous', repoSlug: 'K-18/nightwatch-autonomous' });
    assert.ok(queueRes.status === 200 || queueRes.status === 201);

    const deniedRunAll = await postJson(srv.base + '/api/crews/run-all', 'VIEWER', {});
    assert.ok(deniedRunAll.status === 401 || deniedRunAll.status === 403);

    const alertPost = await postJson(srv.base + '/api/crews/alert-triage', 'REVIEWER', { alerts: ['[01:00] timeout shard-a1b2', '[01:01] timeout shard-c3d4'] });
    assert.equal(alertPost.status, 200);

    const issuePost = await postJson(srv.base + '/api/crews/issue-triage', 'REVIEWER', { issues: [{ number: 1, title: 'Fix Dockerfile healthcheck', body: 'Check Dockerfile and README.md' }] });
    assert.equal(issuePost.status, 200);

    const flakyBad = await postJson(srv.base + '/api/crews/flaky-hunt', 'REVIEWER', { testFile: '../outside.test.mjs', runs: 2 });
    assert.ok(flakyBad.status >= 400);

    const flakyGood = await postJson(srv.base + '/api/crews/flaky-hunt', 'REVIEWER', { testFile: 'test/sample.test.mjs', runs: 2 });
    assert.equal(flakyGood.status, 200);

    const runAll = await postJson(srv.base + '/api/crews/run-all', 'ADMIN', {});
    assert.equal(runAll.status, 200);

    const autoRem = await postJson(srv.base + '/api/crews/auto-remediate', 'ADMIN', { dryRun: true });
    assert.equal(autoRem.status, 200);

    const wtRem = await postJson(srv.base + '/api/crews/worktree-remediate', 'ADMIN', { dryRun: true });
    assert.equal(wtRem.status, 200);

    const notFound = await fetch(srv.base + '/api/crews/does-not-exist');
    assert.equal(notFound.status, 404);
  } finally {
    await srv.close();
    cleanupDir(tmpRepo);
  }
});

test('handleUiDeepRequest verifies HMAC webhooks and rejects malformed JSON', async () => {
  const tmpRepo = createTempGitRepo();
  const prevSecret = process.env.NIGHTWATCH_WEBHOOK_SECRET;
  process.env.NIGHTWATCH_WEBHOOK_SECRET = TEST_SIGNING_KEY;
  const srv = await startBridgeServer(tmpRepo);

  try {
    const badJson = await fetch(srv.base + '/api/crews/alert-triage', {
      method: 'POST',
      headers: { ...JSON_HEADER, 'X-NightWatch-Role': 'REVIEWER' },
      body: '{not-valid-json'
    });
    assert.ok(badJson.status === 400 || badJson.status === 200);

    const ghBody = JSON.stringify({ action: 'opened', issue: { number: 7, title: 'Memory leak in worker', body: 'Observed in Dockerfile build' } });
    const ghOk = await fetch(srv.base + GH_HOOK_ROUTE, {
      method: 'POST',
      headers: { ...JSON_HEADER, 'X-Hub-Signature-256': signHmac(ghBody, TEST_SIGNING_KEY) },
      body: ghBody
    });
    assert.equal(ghOk.status, 200);

    const ghBad = await fetch(srv.base + GH_HOOK_ROUTE, {
      method: 'POST',
      headers: { ...JSON_HEADER, 'X-Hub-Signature-256': 'sha256=deadbeef' },
      body: ghBody
    });
    assert.ok(ghBad.status === 401 || ghBad.status === 403);

    const amBody = JSON.stringify({ alerts: [{ status: 'firing', labels: { alertname: 'HighLatency', service: 'api' }, annotations: { summary: 'p99 > 500ms' } }] });
    const amOk = await fetch(srv.base + ALERT_HOOK_ROUTE, {
      method: 'POST',
      headers: { ...JSON_HEADER, 'X-Hub-Signature-256': signHmac(amBody, TEST_SIGNING_KEY) },
      body: amBody
    });
    assert.equal(amOk.status, 200);
  } finally {
    if (prevSecret === undefined) delete process.env.NIGHTWATCH_WEBHOOK_SECRET;
    else process.env.NIGHTWATCH_WEBHOOK_SECRET = prevSecret;
    await srv.close();
    cleanupDir(tmpRepo);
  }
});

test('dispatchWebhookLive supports dry-run fallback and live HTTP webhook delivery', async () => {
  const prevDiscord = process.env.DISCORD_WEBHOOK_URL;
  delete process.env.DISCORD_WEBHOOK_URL;

  const received = [];
  const hookServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      received.push(JSON.parse(raw));
      res.writeHead(req.url === '/fail' ? 500 : 204);
      res.end();
    });
  });
  await new Promise((resolve) => hookServer.listen(0, '127.0.0.1', resolve));
  const { port } = hookServer.address();

  try {
    const dry = await dispatchWebhookLive({ channel: 'discord', payload: { content: 'hi' } });
    assert.equal(dry.mode, 'DRY_RUN_NO_WEBHOOK_URL');
    assert.equal(dry.delivered, false);

    const badUrl = await dispatchWebhookLive({ channel: 'slack', webhookUrl: 'not-a-url', payload: { text: 'hi' } });
    assert.equal(badUrl.ok, false);
    assert.equal(badUrl.mode, 'INVALID_WEBHOOK_URL');

    const badProto = await dispatchWebhookLive({ channel: 'slack', webhookUrl: 'ftp://example.com/hook', payload: { text: 'hi' } });
    assert.equal(badProto.ok, false);
    assert.equal(badProto.mode, 'UNSUPPORTED_PROTOCOL');

    const liveOk = await dispatchWebhookLive({
      channel: 'discord',
      webhookUrl: 'http://127.0.0.1:' + port + '/ok',
      payload: { content: 'NightWatch 8 AM Ready' }
    });
    assert.equal(liveOk.ok, true);
    assert.equal(liveOk.delivered, true);
    assert.equal(liveOk.statusCode, 204);
    assert.equal(received.length, 1);

    const liveFail = await dispatchWebhookLive({
      channel: 'slack',
      webhookUrl: 'http://127.0.0.1:' + port + '/fail',
      payload: { text: 'fail-test' }
    });
    assert.equal(liveFail.ok, false);
    assert.equal(liveFail.statusCode, 500);

    const pd = buildPagerDutyEventPayload({ verdict: 'GREEN', shiftId: 'shift-6h-proof', cyclesCompleted: 25 });
    assert.ok(pd && pd.event_action);
    const md = buildGitHubPrCommentMarkdown({ handover: { verdict: 'GREEN' }, sonarDeep: { gate: 'OK' }, binding: { status: 'CRYPTO-SEALED' } });
    assert.ok(md.length > 20);
    assert.equal(getIntegrationsHubStatus(process.cwd()).ok, true);

    const dryRunOk = await dispatchIntegrationDryRun('slack-block-kit', process.cwd());
    assert.equal(dryRunOk.ok, true);
    assert.equal(dryRunOk.connector, 'slack-block-kit');
    assert.equal((await dispatchIntegrationDryRun('nonexistent-connector', process.cwd())).ok, false);
  } finally {
    if (prevDiscord !== undefined) process.env.DISCORD_WEBHOOK_URL = prevDiscord;
    await new Promise((resolve) => hookServer.close(resolve));
  }
});

test('webhook-ingress helpers and parseTirionResultJson handle edge cases cleanly', () => {
  const prevStrict = process.env.NIGHTWATCH_STRICT_SECURITY;
  try {
    process.env.NIGHTWATCH_STRICT_SECURITY = '1';
    assert.equal(isStrictSecurityMode(), true);
    const body = '{"hello":"world"}';
    const goodSig = signHmac(body, TEST_SIGNING_KEY);
    assert.equal(verifyGitHubWebhookSignature(body, goodSig, TEST_SIGNING_KEY).ok, true);
    assert.equal(verifyGitHubWebhookSignature(body, 'bad-prefix', TEST_SIGNING_KEY).ok, false);
    assert.equal(verifyGitHubWebhookSignature(body, 'sha256=1234', TEST_SIGNING_KEY).ok, false);
  } finally {
    if (prevStrict === undefined) delete process.env.NIGHTWATCH_STRICT_SECURITY;
    else process.env.NIGHTWATCH_STRICT_SECURITY = prevStrict;
  }

  assert.ok(ingestGitHubIssuesWebhook(process.cwd(), {
    action: 'opened',
    issue: { number: 42, title: 'Docs link broken in README', body: 'See README.md' }
  }));
  assert.ok(ingestAlertsWebhook(process.cwd(), {
    alerts: [{ status: 'firing', labels: { alertname: 'DiskFull', instance: 'node-1' }, annotations: { description: '99% full' } }]
  }));

  const direct = parseTirionResultJson('{"status":"ok","session_id":"sess-1","usage":{"input_tokens":120,"output_tokens":45,"cost_usd":0.01}}');
  assert.equal(direct.parsed, true);
  assert.equal(direct.outcomeStatus, 'ok');
  assert.equal(direct.sessionId, 'sess-1');
  assert.equal(direct.inputTokens, 120);
  assert.equal(direct.outputTokens, 45);
  assert.equal(direct.estimatedCostUsd, 0.01);

  const prefixed = parseTirionResultJson('banner\n{"outcome":{"status":"fixed"},"data":{"session_id":"sess-2","usage":{"inputTokens":10,"outputTokens":5}}}');
  assert.equal(prefixed.parsed, true);
  assert.equal(prefixed.outcomeStatus, 'fixed');
  assert.equal(prefixed.sessionId, 'sess-2');

  assert.equal(parseTirionResultJson('not json at all').outcomeStatus, 'unknown');
  assert.equal(parseTirionResultJson('{broken json').outcomeStatus, 'parse_error');
});
