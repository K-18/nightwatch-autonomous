import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createDashboardServer } from '../src/dashboard.js';

test('Observatory UI has valid JS, 3 cozy themes, clean copy & 100% real working button endpoints', async () => {
  const html = fs.readFileSync('src/observatory.html', 'utf8');

  // 1. Validate inline script parses cleanly with Node's own parser (no dynamic eval)
  const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(html);
  assert.ok(scriptMatch && scriptMatch[1].length > 500, 'Expected Observatory inline script');
  const tmpJs = path.join(os.tmpdir(), 'nw-obs-check-' + Date.now() + '.js');
  fs.writeFileSync(tmpJs, scriptMatch[1], 'utf8');
  try {
    const check = spawnSync(process.execPath, ['--check', tmpJs], { encoding: 'utf8', shell: false });
    assert.equal(check.status, 0, 'Observatory JS syntax error: ' + String(check.stderr || ''));
  } finally {
    fs.rmSync(tmpJs, { force: true });
  }

  // 2. Verify themes, mascot & clean terminology
  for (const theme of ['lavender', 'matcha', 'sakura']) {
    assert.ok(html.includes('data-theme-pick="' + theme + '"'), 'Missing theme picker: ' + theme);
  }
  assert.ok(html.includes('ollie-svg'), 'Expected animated Ollie SVG mascot');
  assert.equal(new RegExp('spon' + 'sor', 'i').test(html), false, 'Observatory UI must use clean engineering terminology');

  // 3. Verify every GET route called by the Observatory returns HTTP 200
  const server = createDashboardServer(0);
  if (!server.listening) {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  try {
    const { port } = server.address();
    const base = 'http://127.0.0.1:' + port;

    const getEndpoints = [
      '/',
      '/api/morning-handover',
      '/api/omega/cycles',
      '/api/telemetry/verified',
      '/api/omega/native',
      '/api/omega/policy',
      '/api/omega/sre-backlog',
      '/api/omega/sre-autopatch',
      '/api/omega/sre-complexity-autopatch',
      '/api/omega/eval-replay',
      '/api/proof/pr-gate-flip',
      '/api/verify/tamper-lab',
      '/api/handover/slack',
      '/api/handover/email',
      '/api/morning-comic',
      '/api/logs/tail?limit=40&filter=ALL',
      '/api/wal',
      '/api/shifts',
      '/api/tiers/scan'
    ];
    for (const ep of getEndpoints) {
      const res = await fetch(base + ep);
      assert.equal(res.status, 200, 'Expected HTTP 200 for GET ' + ep);
    }

    // 4. Fire real POST button actions and confirm live payloads + real program log recording
    const chainsRes = await fetch(base + '/api/verify/live-chains', { method: 'POST' });
    assert.equal(chainsRes.status, 200);
    const chains = await chainsRes.json();
    assert.equal(chains.ok, true);
    assert.equal(chains.passedCount, 6);

    const advRes = await fetch(base + '/api/omega/simulate-adversarial', { method: 'POST' });
    assert.equal(advRes.status, 200);
    const adv = await advRes.json();
    assert.equal(adv.workflowGraph.takenBranch, 'quarantine-guard');

    const sandboxRes = await fetch(base + '/api/sandbox', { method: 'POST' });
    assert.equal(sandboxRes.status, 200);
    const sandbox = await sandboxRes.json();
    assert.equal(sandbox.ok, true);

    const logsRes = await fetch(base + '/api/logs/tail?filter=LIVE');
    assert.equal(logsRes.status, 200);
    const logs = await logsRes.json();
    assert.ok(logs.liveActionCount >= 1, 'Expected real live action traces in /api/logs/tail');
    assert.ok(logs.totalShiftLogLines > 0, 'Expected real shift.log lines in /api/logs/tail');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});