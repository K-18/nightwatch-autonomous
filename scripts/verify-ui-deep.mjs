import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { handleUiDeepRequest } from '../src/ui-deep-bridge.js';

const REPO_ROOT = process.cwd();
const LAYERS = [
  'nightwatch-sensory',
  'nightwatch-cinematic',
  'nightwatch-hyperreal',
  'nightwatch-immersion',
  'nightwatch-synesthesia',
  'nightwatch-quantum',
  'nightwatch-astral',
  'nightwatch-featherlight',
  'nightwatch-deep'
];

// 1. Verify syntax & zero Math.random() hotspots across all UI scripts and bridge
const jsTargets = [
  'src/ui-deep-bridge.js',
  'src/enterprise-governance.js',
  'src/docs-drift-checker.js',
  'src/flaky-test-hunter.js',
  'src/config-drift-checker.js',
  'src/alert-triage-desk.js',
  'src/remediation-pack.js',
  'src/issue-triage-desk.js',
  'src/crew-orchestrator.js',
  'src/state-store.js',
  'src/crew-executor.js',
  'src/webhook-ingress.js',
  'src/worktree-escalator.js',
  'src/dashboard.js',
  'docs/nightwatch-render-worker.js',
  'docs/nightwatch-audio-worklet.js',
  ...LAYERS.map((n) => `docs/${n}.js`)
];

for (const rel of jsTargets) {
  const full = path.resolve(REPO_ROOT, rel);
  assert.ok(fs.existsSync(full), `Missing script: ${rel}`);
  execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
  const src = fs.readFileSync(full, 'utf8');
  if (rel.startsWith('docs/nightwatch-') || rel === 'src/ui-deep-bridge.js') {
    assert.ok(!src.includes('Math.random('), `Sonar hotspot risk: Math.random() found in ${rel}`);
  }
}

// 2. Verify all 3 HTML surfaces reference every shared layer cleanly
const surfaces = [
  { file: 'docs/index.html', prefix: './' },
  { file: 'src/morning-daily.html', prefix: '/assets/' },
  { file: 'src/observatory.html', prefix: '/assets/' }
];
for (const s of surfaces) {
  const html = fs.readFileSync(path.resolve(REPO_ROOT, s.file), 'utf8');
  for (const name of LAYERS) {
    assert.ok(html.includes(`${s.prefix}${name}.css`), `${s.file} missing ${name}.css`);
    assert.ok(html.includes(`${s.prefix}${name}.js`), `${s.file} missing ${name}.js`);
  }
}

// 3. Verify src/dashboard.js delegates to handleUiDeepRequest
const dashSrc = fs.readFileSync(path.resolve(REPO_ROOT, 'src/dashboard.js'), 'utf8');
assert.ok(dashSrc.includes('handleUiDeepRequest'), 'src/dashboard.js must delegate to handleUiDeepRequest');

// 4. Spin up loopback HTTP server to verify real routes, SSE stream, POST decision hash-chain & traversal guard
const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  if (handleUiDeepRequest(req, res, url, REPO_ROOT)) return;
  res.writeHead(404);
  res.end('Not handled');
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;

try {
  // Check deep CSS/JS/Worker/Worklet
  for (const asset of [
    '/assets/nightwatch-deep.css',
    '/assets/nightwatch-deep.js',
    '/assets/nightwatch-render-worker.js',
    '/assets/nightwatch-audio-worklet.js'
  ]) {
    const r = await fetch(base + asset);
    assert.equal(r.status, 200, `Expected 200 for ${asset}`);
  }

  // Check path traversal rejection
  const trav = await fetch(base + '/assets/..%2F..%2Fpackage.json');
  assert.equal(trav.status, 404, 'Traversal path must not be served');

  // Check /api/ui/deep-state live codebase hydration
  const stateRes = await fetch(base + '/api/ui/deep-state');
  assert.equal(stateRes.status, 200);
  const stateJson = await stateRes.json();
  assert.equal(stateJson.ok, true);
  assert.ok(stateJson.merkle.leafCount >= 35, 'Expected >= 35 Merkle leaves');
  assert.ok(stateJson.workflow.nodes.length >= 6, 'Expected >= 6 Omega DAG nodes');
  assert.ok(stateJson.diffs.length >= 2, 'Expected >= 2 real codebase diffs');

  // Check POST /api/ui/decision real SHA-256 hash chain
  const decRes = await fetch(base + '/api/ui/decision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ itemId: 'verify-ui-deep', action: 'APPROVE', note: 'Automated loopback harness check' })
  });
  assert.equal(decRes.status, 200);
  const decJson = await decRes.json();
  assert.equal(decJson.ok, true);
  assert.match(decJson.entry.hash, /^[0-9a-f]{64}$/, 'Expected 64-hex SHA-256 hash on signed decision');

  // Check GET /api/enterprise/status + POST /api/enterprise/queue + RBAC rejection
  const entRes = await fetch(base + '/api/enterprise/status');
  assert.equal(entRes.status, 200);
  const entJson = await entRes.json();
  assert.equal(entJson.ok, true);
  assert.equal(entJson.breaker.tripped, false);
  const rbacDeny = await fetch(base + '/api/ui/decision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'VIEWER' },
    body: JSON.stringify({ itemId: 'rbac-test', action: 'ROLLBACK' })
  });
  assert.equal(rbacDeny.status, 403, 'VIEWER must be blocked from ROLLBACK');
  const qRes = await fetch(base + '/api/enterprise/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'ADMIN' },
    body: JSON.stringify({ repo: 'K-18/nightwatch-autonomous', branch: 'main', priority: 'HIGH' })
  });
  assert.equal(qRes.status, 200);

  // Check Crew 5 (Docs Drift) & Crew 6 (Flaky Test Hunter + traversal guard)
  const driftRes = await fetch(base + '/api/crews/docs-drift');
  assert.equal(driftRes.status, 200);
  const driftJson = await driftRes.json();
  assert.equal(driftJson.ok, true, 'Docs drift must be 0 broken links / 0 missing scripts');
  const flakyBad = await fetch(base + '/api/crews/flaky-hunt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'ADMIN' },
    body: JSON.stringify({ testFile: '../package.json', runs: 2 })
  });
  assert.equal(flakyBad.status, 400, 'Flaky hunter must reject traversal paths');

  // Check Crew 7 (Config Drift), Crew 8 (Alert Triage) & Unified Remediation Pack
  const cfgRes = await fetch(base + '/api/crews/config-drift');
  assert.equal(cfgRes.status, 200);
  const cfgJson = await cfgRes.json();
  assert.equal(cfgJson.ok, true, 'Config drift must be 0 across Dockerfile, Compose, CI & Sonar');
  const triRes = await fetch(base + '/api/crews/alert-triage');
  assert.equal(triRes.status, 200);
  const triJson = await triRes.json();
  assert.equal(triJson.ok, true);
  const triPostDeny = await fetch(base + '/api/crews/alert-triage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'VIEWER' },
    body: JSON.stringify({ alerts: [{ source: 'ci', severity: 'ERROR', message: 'timeout 101' }] })
  });
  assert.equal(triPostDeny.status, 403, 'VIEWER must be blocked from POST /api/crews/alert-triage');
  const packRes = await fetch(base + '/api/crews/remediation-pack');
  assert.equal(packRes.status, 200);
  const packJson = await packRes.json();
  assert.equal(packJson.crewsCovered, 9);
  assert.ok(packJson.prMarkdown.includes('9-Crew Telemetry Summary'));
  // Check Crew 9 (Issue Triage) & 9-Crew Mission Orchestrator + RBAC
  const issRes = await fetch(base + '/api/crews/issue-triage');
  assert.equal(issRes.status, 200);
  const runDeny = await fetch(base + '/api/crews/run-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'VIEWER' },
    body: JSON.stringify({})
  });
  assert.equal(runDeny.status, 403, 'VIEWER must be blocked from POST /api/crews/run-all');
  const runOk = await fetch(base + '/api/crews/run-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'ADMIN' },
    body: JSON.stringify({})
  });
  assert.equal(runOk.status, 200);
  const runJson = await runOk.json();
  assert.equal(runJson.crewsExecuted, 9);
  assert.equal(runJson.missionChain.ok, true);
  const remDeny = await fetch(base + '/api/crews/auto-remediate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'VIEWER' },
    body: JSON.stringify({ dryRun: true })
  });
  assert.equal(remDeny.status, 403, 'VIEWER must be blocked from POST /api/crews/auto-remediate');
  const remOk = await fetch(base + '/api/crews/auto-remediate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'ADMIN' },
    body: JSON.stringify({ dryRun: true })
  });
  assert.equal(remOk.status, 200);
  const remJson = await remOk.json();
  assert.equal(remJson.ok, true);
  assert.ok(typeof remJson.patchHash === 'string' && remJson.patchHash.length === 64);
  const whRes = await fetch(base + '/api/crews/webhooks/github-issues', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ issue: { number: 99, title: 'Docs drift in README.md', body: 'Check src/docs-drift-checker.js' } })
  });
  assert.equal(whRes.status, 200);
  const whJson = await whRes.json();
  assert.equal(whJson.ingested, 1);
  const wtDeny = await fetch(base + '/api/crews/worktree-remediate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'VIEWER' },
    body: JSON.stringify({ dryRun: true })
  });
  assert.equal(wtDeny.status, 403, 'VIEWER must be blocked from POST /api/crews/worktree-remediate');
  const wtOk = await fetch(base + '/api/crews/worktree-remediate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'ADMIN' },
    body: JSON.stringify({ dryRun: true })
  });
  assert.equal(wtOk.status, 200);
  const wtJson = await wtOk.json();
  assert.equal(wtJson.isolatedWorktreeReady, true);

  // Check GET /api/ui/stream real SSE event frame
  const sseFrame = await new Promise((resolve, reject) => {
    const req = http.get(base + '/api/ui/stream', (res) => {
      assert.equal(res.statusCode, 200);
      assert.ok(String(res.headers['content-type']).includes('text/event-stream'));
      let buf = '';
      res.on('data', (chunk) => {
        buf += String(chunk);
        if (buf.includes('event: telemetry')) {
          req.destroy();
          resolve(buf);
        }
      });
    });
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
    setTimeout(() => { req.destroy(); reject(new Error('SSE stream timeout')); }, 3000);
  });
  assert.ok(sseFrame.includes('leafCount'), 'SSE telemetry frame missing leafCount');

  console.log(`[VERIFY-UI-DEEP GREEN] ${LAYERS.length} layers x 3 surfaces · Worker + Worklet + SSE + POST SHA-256 Ledger + ${stateJson.merkle.leafCount} Merkle leaves verified`);
} finally {
  server.close();
}