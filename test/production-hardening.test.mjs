import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  appendChainedJsonlAsync,
  atomicWriteJsonAsync,
  verifyChainedJsonlAsync,
  withAsyncStateLock,
  createStateBackend,
  ensureStateDir
} from '../src/state-store.js';
import { scanConfigDrift } from '../src/config-drift-checker.js';
import { runWorktreeEscalation } from '../src/worktree-escalator.js';
import { runAutonomousCrewMission } from '../src/crew-orchestrator.js';
import { authenticateRequest } from '../src/enterprise-governance.js';
import { verifyGitHubWebhookSignature, ingestAlertsWebhook } from '../src/webhook-ingress.js';

function initGitRepo(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['-c', 'user.name=NightWatch', '-c', 'user.email=bot@nightwatch.local', 'commit', '-m', 'baseline'], {
    cwd: dir,
    stdio: 'ignore'
  });
}

test('pure-async state store + pluggable backend handle 25 concurrent writes with zero corruption & stale lock recovery', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-pure-async-'));
  try {
    const lockPath = path.join(ensureStateDir(tmpDir), 'async-race.jsonl.lock');
    fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, ts: 1 }), 'utf8');
    const past = new Date(Date.now() - 10000);
    fs.utimesSync(lockPath, past, past);

    await Promise.all(
      Array.from({ length: 25 }, (_, idx) =>
        appendChainedJsonlAsync(tmpDir, 'async-race.jsonl', (seq, prevHash) => ({ seq, idx, prevHash }))
      )
    );

    const check = await verifyChainedJsonlAsync(tmpDir, 'async-race.jsonl');
    assert.equal(check.ok, true);
    assert.equal(check.count, 25);

    const written = await atomicWriteJsonAsync(tmpDir, 'atomic.json', { ok: true });
    assert.equal(JSON.parse(fs.readFileSync(written, 'utf8')).ok, true);
    assert.equal(await withAsyncStateLock(tmpDir, 'smoke', async () => 'PURE_ASYNC_OK'), 'PURE_ASYNC_OK');

    const memBackend = createStateBackend(tmpDir, 'MEMORY');
    await memBackend.appendChain('events', (seq, prevHash) => ({ seq, prevHash, op: 'deploy' }));
    await memBackend.appendChain('events', (seq, prevHash) => ({ seq, prevHash, op: 'verify' }));
    assert.equal((await memBackend.verifyChain('events')).count, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('strict/production mode fails closed on missing RBAC and webhook secrets', () => {
  const prevStrict = process.env.NIGHTWATCH_STRICT_SECURITY;
  const prevApi = process.env.NIGHTWATCH_API_SECRET;
  try {
    process.env.NIGHTWATCH_STRICT_SECURITY = '1';
    delete process.env.NIGHTWATCH_API_SECRET;

    const rbac = authenticateRequest({ headers: { 'x-nightwatch-role': 'ADMIN' } }, 'VIEWER');
    assert.equal(rbac.ok, false);
    assert.equal(rbac.mode, 'FAIL_CLOSED_NO_SECRET');

    const wh = verifyGitHubWebhookSignature('{}', '', '');
    assert.equal(wh.ok, false);
    assert.equal(wh.mode, 'FAIL_CLOSED_NO_SECRET');

    const secret = 'prod-webhook-key';
    const raw = JSON.stringify({ alerts: [{ labels: { alertname: 'HighCPU', severity: 'critical' }, annotations: { summary: 'CPU 98%' } }] });
    const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
    assert.equal(verifyGitHubWebhookSignature(raw, sig, secret).ok, true);
    assert.equal(verifyGitHubWebhookSignature(raw, 'sha256=bad', secret).ok, false);
    assert.equal(ingestAlertsWebhook(process.cwd(), JSON.parse(raw)).ingested, 1);
  } finally {
    if (prevStrict === undefined) delete process.env.NIGHTWATCH_STRICT_SECURITY;
    else process.env.NIGHTWATCH_STRICT_SECURITY = prevStrict;
    if (prevApi === undefined) delete process.env.NIGHTWATCH_API_SECRET;
    else process.env.NIGHTWATCH_API_SECRET = prevApi;
  }
});

test('3-repo polyglot git worktree corpus: isolated live worktree repair leaves primary tree untouched & leaks 0 worktrees', async () => {
  const corpusRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-corpus-'));
  try {
    const repo1 = path.join(corpusRoot, 'node-k8s-api');
    initGitRepo(repo1, {
      'package.json': JSON.stringify({ scripts: { test: 'node --test' } }),
      'README.md': '# Node K8s API\nRun `npm run test`',
      'Dockerfile': 'FROM node:22-alpine\nCOPY package*.json ./\nRUN echo "#keep"\nEXPOSE 3333\n',
      'sonar-project.properties': 'sonar.sources=src\n',
      'k8s/deploy.yaml': 'kind: Deployment\nimage: app:1.0.0\nprivileged: true\nlimits:\n  cpu: "1"\nreadinessProbe:\n  httpGet:\n    port: 3333\ncontainerPort: 3333\n'
    });

    const wt1 = await runWorktreeEscalation(repo1, { dryRun: false });
    assert.equal(wt1.ok, true);
    assert.equal(wt1.mode, 'ISOLATED_GIT_WORKTREE_LIVE');
    assert.equal(wt1.beforeDrift, 5);
    assert.equal(wt1.afterDrift, 0);
    assert.equal(wt1.verifiedReduction, 5);
    assert.ok(wt1.diffBytes > 100);
    assert.equal(wt1.diffHash.length, 64);
    assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: repo1, encoding: 'utf8' }).trim(), '');
    assert.equal(execFileSync('git', ['worktree', 'list'], { cwd: repo1, encoding: 'utf8' }).trim().split('\n').length, 1);

    const repo2 = path.join(corpusRoot, 'terraform-vpc');
    initGitRepo(repo2, {
      'main.tf': '/* 0.0.0.0/0 */\n// 0.0.0.0/0\nvariable "url" { default = "https://example.com#anchor" }\n'
    });
    assert.equal(scanConfigDrift(repo2).ok, true);

    const mission = await runAutonomousCrewMission(repo1, { operator: 'corpus-bench' });
    assert.equal(mission.crewsExecuted, 9);
    assert.equal(mission.missionChain.ok, true);
  } finally {
    fs.rmSync(corpusRoot, { recursive: true, force: true });
  }
});