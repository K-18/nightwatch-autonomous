import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseTirionVortexStatusJson, runTirionVortexGate } from '../src/omega-crew/tirion-native-gates.js';

test('Best Morning Report 5-format artifacts & public GitHub Pages parity are complete and GREEN', () => {
  const handover = JSON.parse(fs.readFileSync('docs/MORNING_HANDOVER.json', 'utf8'));
  assert.equal(handover.verdict?.rag, 'GREEN');
  assert.ok(Array.isArray(handover.castScript) && handover.castScript.length >= 4, '3-agent cast voicemail script must exist');
  assert.ok(Array.isArray(handover.honestBlotter) && handover.honestBlotter.length >= 4, 'Honest night blotter must exist');

  const discord = JSON.parse(fs.readFileSync('docs/MORNING_DISCORD_PAYLOAD.json', 'utf8'));
  assert.ok(Array.isArray(discord.embeds) && discord.embeds.length === 1);
  assert.ok(discord.embeds[0].title.includes('GREEN'));
  assert.ok(discord.embeds[0].fields.length >= 4);

  const dailyHtml = fs.readFileSync('src/morning-daily.html', 'utf8');
  assert.ok(dailyHtml.includes('/assets/nightwatch-sensory.js') && dailyHtml.includes('/assets/nightwatch-sensory.css'), 'src/morning-daily.html missing shared sensory asset links');
  const sensoryCss = fs.readFileSync('docs/nightwatch-sensory.css', 'utf8');
  const sensoryJs = fs.readFileSync('docs/nightwatch-sensory.js', 'utf8');
  for (const tok of ['#nwScrollProgress', '#nwAuroraCurtain', '#nwAcousticStrip', '#nwSensoryDock']) {
    assert.ok(sensoryCss.includes(tok), 'docs/nightwatch-sensory.css missing: ' + tok);
  }
  for (const tok of ['initNightwatchSensorySuite', 'runShiftSonification', 'startSpectrumVisualizer', 'applyAcousticPreset']) {
    assert.ok(sensoryJs.includes(tok), 'docs/nightwatch-sensory.js missing: ' + tok);
  }
  const cinematicCss = fs.readFileSync('docs/nightwatch-cinematic.css', 'utf8');
  const cinematicJs = fs.readFileSync('docs/nightwatch-cinematic.js', 'utf8');
  for (const tok of ['#nwOrbitalStage', '#nwCmdBackdrop', 'data-nw-palette="aurora"']) {
    assert.ok(cinematicCss.includes(tok), 'docs/nightwatch-cinematic.css missing: ' + tok);
  }
  for (const tok of ['initCelestialObservatory', 'buildFibonacciSphere', 'mountCommandPalette', 'runButtonControlAudit']) {
    assert.ok(cinematicJs.includes(tok), 'docs/nightwatch-cinematic.js missing: ' + tok);
  }
  const obsHtml = fs.readFileSync('src/observatory.html', 'utf8');
  assert.ok(obsHtml.includes('/assets/nightwatch-cinematic.js'), 'src/observatory.html missing cinematic layer');
  assert.ok(dailyHtml.includes('/assets/nightwatch-cinematic.js'), 'src/morning-daily.html missing cinematic layer');
  const pagesHtml = fs.readFileSync('docs/index.html', 'utf8');
  for (const needle of [
    'threeLayerOverview',
    'morningReportShowcase',
    'MORNING_COMIC.svg',
    'MORNING_DISCORD_PAYLOAD.json',
    'MORNING_EMAIL_DIGEST.html',
    'speechSynthesis',
    'crypto.subtle',
    'nwSurrealCss',
    'nwSurrealCanvas',
    'nwCelestialArc',
    'initSurrealAtmosphere',
    'nightwatch-sensory.css',
    'nightwatch-sensory.js',
    'nightwatch-cinematic.css',
    'nightwatch-cinematic.js'
  ]) {
    assert.ok(pagesHtml.includes(needle), 'docs/index.html missing parity token: ' + needle);
  }
});

test('Native Tirion Vortex status JSON parser & keyless CI gate work cleanly', () => {
  const sample = JSON.stringify({
    schema: 1,
    command: 'vortex.status',
    data: {
      phase: 'disabled',
      message: 'Vortex is off.',
      available_tools: [],
      connection: {
        name: 'cloud_eu-k-18',
        deployment: 'cloud_eu',
        server_url: 'https://sonarcloud.io',
        organization: 'k-18'
      }
    }
  });
  const parsed = parseTirionVortexStatusJson(sample);
  assert.equal(parsed.parsed, true);
  assert.equal(parsed.connectionName, 'cloud_eu-k-18');
  assert.equal(parsed.organization, 'k-18');
  assert.equal(parsed.serverUrl, 'https://sonarcloud.io');

  const prev = process.env.NIGHTWATCH_SKIP_TIRION_GATES;
  process.env.NIGHTWATCH_SKIP_TIRION_GATES = '1';
  try {
    const skipped = runTirionVortexGate(process.cwd());
    assert.equal(skipped.ok, true);
    assert.equal(skipped.available, false);
  } finally {
    if (prev === undefined) delete process.env.NIGHTWATCH_SKIP_TIRION_GATES;
    else process.env.NIGHTWATCH_SKIP_TIRION_GATES = prev;
  }
});
