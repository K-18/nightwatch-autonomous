import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDashboardServer } from '../src/dashboard.js';
import { ratingToGrade, verifyCommittedSonarDeepReceipts } from '../src/omega-crew/sonar-deep-telemetry.js';
import { runTirionDeepSuite } from '../src/omega-crew/tirion-deep-suite.js';
import { buildOmegaTriEngineBinding, exportRealShiftCycleFeed } from '../src/omega-crew/omega-deep-reinforcement.js';
import { dispatchIntegrationDryRun, getIntegrationsHubStatus } from '../src/omega-crew/integrations-hub.js';

test('Tri-engine deep suites (Sonar A/A/A + SARIF, Tirion Deep, Omega Binding) & Integrations Hub pass 100%', async () => {
  assert.equal(ratingToGrade('1.0'), 'A');
  assert.equal(ratingToGrade('3.0'), 'C');

  const sonar = verifyCommittedSonarDeepReceipts(process.cwd());
  assert.equal(sonar.ok, true);
  assert.equal(sonar.sarifValid, true);

  const prevSkip = process.env.NIGHTWATCH_SKIP_TIRION_GATES;
  process.env.NIGHTWATCH_SKIP_TIRION_GATES = '1';
  try {
    const tirion = runTirionDeepSuite(process.cwd());
    assert.equal(tirion.ok, true);
    assert.ok(tirion.contracts.promptTemplatesCount >= 4);
  } finally {
    if (prevSkip === undefined) delete process.env.NIGHTWATCH_SKIP_TIRION_GATES;
    else process.env.NIGHTWATCH_SKIP_TIRION_GATES = prevSkip;
  }

  const binding = buildOmegaTriEngineBinding(process.cwd());
  assert.equal(binding.ok, true);
  assert.equal(binding.triEngineBindingSha256.length, 64);

  const feed = exportRealShiftCycleFeed(process.cwd());
  assert.equal(feed.totalCycles, 25);
  assert.equal(feed.cycles.filter((c) => c.ok).length, 25);

  const hub = getIntegrationsHubStatus(process.cwd());
  assert.equal(hub.ok, true);
  assert.equal(hub.readyCount, 5);
  const dry = await dispatchIntegrationDryRun('pagerduty-events-v2', process.cwd());
  assert.equal(dry.ok, true);
});

test('Public GitHub Pages UI has zero broken asset fetches, all 6 Morning Report tabs & real 25-cycle logs', () => {
  const html = fs.readFileSync('docs/index.html', 'utf8');
  for (const id of [
    'nwPaletteSwitcher',
    'nwPourCoffeeBtn',
    'nwAudioWave',
    'nwPlayCastBtn',
    'nwCycleSlider',
    'nwCycleCrashBtn',
    'nwCycleInspector',
    'triEngineIntegrationsHub',
    'nwSonarDeepCard',
    'nwTirionDeepCard',
    'nwTriBindingCard',
    'nwIntegrationsList'
  ]) {
    assert.ok(html.includes(id), 'docs/index.html missing interactive element: ' + id);
  }

  const relFetches = [...new Set([...html.matchAll(/fetch\(\s*['"](\.\/[^'"]+)['"]/g)].map((m) => m[1]))];
  assert.ok(relFetches.length >= 10, 'Expected at least 10 live artifact fetches on docs/index.html');
  for (const rf of relFetches) {
    const diskPath = 'docs/' + rf.slice(2);
    assert.ok(fs.existsSync(diskPath), 'Missing fetched asset in docs/: ' + diskPath);
  }

  const feedJson = JSON.parse(fs.readFileSync('docs/SHIFT_CYCLE_FEED.json', 'utf8'));
  assert.equal(feedJson.totalCycles, 25);
});

test('Dashboard exposes all 9 live tri-engine, cycle-feed, chaos & integrations HTTP endpoints', async () => {
  const server = createDashboardServer(0);
  if (!server.listening) await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const prevSkip = process.env.NIGHTWATCH_SKIP_TIRION_GATES;
  process.env.NIGHTWATCH_SKIP_TIRION_GATES = '1';
  try {
    const { port } = server.address();
    const base = 'http://127.0.0.1:' + port;
    for (const ep of [
      '/api/telemetry/vortex',
      '/api/telemetry/tirion-deep',
      '/api/telemetry/sonar-deep',
      '/api/omega/unseeded-fix',
      '/api/omega/tri-engine-binding',
      '/api/verify/chaos-matrix',
      '/api/integrations/status'
    ]) {
      const r = await fetch(base + ep);
      assert.equal(r.status, 200, 'Expected HTTP 200 for ' + ep);
      const data = await r.json();
      assert.equal(data.ok, true, 'Expected ok=true for ' + ep);
    }

    const feedRes = await fetch(base + '/api/omega/cycle-feed');
    assert.equal(feedRes.status, 200);
    const feedData = await feedRes.json();
    assert.equal(feedData.totalCycles, 25);

    const postRes = await fetch(base + '/api/integrations/dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connectorId: 'discord-rich-embed' })
    });
    assert.equal(postRes.status, 200);
    const postData = await postRes.json();
    assert.equal(postData.ok, true);
  } finally {
    if (prevSkip === undefined) delete process.env.NIGHTWATCH_SKIP_TIRION_GATES;
    else process.env.NIGHTWATCH_SKIP_TIRION_GATES = prevSkip;
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});