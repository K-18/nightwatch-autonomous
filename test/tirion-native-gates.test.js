import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTirionSecretsJson,
  runTirionSecretsGate,
  runTirionRepoProfile,
  runHotspotRadarScan,
  runInvariantFuzzGate
} from '../src/omega-crew/tirion-native-gates.js';

test('parseTirionSecretsJson accepts clean scan and fails closed on leaked secrets or invalid JSON', () => {
  const clean = parseTirionSecretsJson(JSON.stringify({
    schema: 1,
    command: 'secrets.scan',
    data: { outcome: 'clean', findings: [], catalog: { version: '2.51.0' } }
  }));
  assert.equal(clean.ok, true);
  assert.equal(clean.findingsCount, 0);

  const leaked = parseTirionSecretsJson(JSON.stringify({
    schema: 1,
    command: 'secrets.scan',
    data: { outcome: 'findings', findings: [{ rule: 'aws-key', file: 'src/x.js' }] }
  }));
  assert.equal(leaked.ok, false);
  assert.equal(leaked.findingsCount, 1);

  const corrupt = parseTirionSecretsJson('not-json');
  assert.equal(corrupt.ok, false);
});

test('Resurrected dormant Hot-Spot Radar and Invariant Fuzzer run live on the repository', () => {
  const radar = runHotspotRadarScan(process.cwd());
  assert.equal(radar.ok, true);
  assert.ok(radar.hotspotCount > 0, 'Expected Hot-Spot Radar to rank source files');
  assert.ok(radar.topHotspots.length > 0, 'Expected topHotspots populated');

  const fuzz = runInvariantFuzzGate();
  assert.equal(fuzz.ok, true);
  assert.equal(fuzz.normalizeOk, true);
  assert.equal(fuzz.sortOk, true);
});

test('Native Tirion secrets scan and repo profile run cleanly or degrade gracefully when CLI absent', () => {
  const sec = runTirionSecretsGate(process.cwd());
  assert.equal(sec.ok, true, `Unexpected secrets gate failure: ${sec.summary}`);
  const prof = runTirionRepoProfile(process.cwd());
  assert.equal(prof.ok, true);
});
