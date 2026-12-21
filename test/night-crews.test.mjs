import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanDocsDrift } from '../src/docs-drift-checker.js';
import { huntFlakyTest } from '../src/flaky-test-hunter.js';
import { scanConfigDrift } from '../src/config-drift-checker.js';
import { triageOvernightAlerts } from '../src/alert-triage-desk.js';
import { buildRemediationPack } from '../src/remediation-pack.js';

test('scanDocsDrift passes on current repository and catches broken links & missing scripts', () => {
  const live = scanDocsDrift(process.cwd());
  assert.equal(live.ok, true);
  assert.ok(live.filesScanned >= 1);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-drift-test-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }), 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'README.md'), 'See [Ghost](./docs/DOES_NOT_EXIST.md) and run `npm run fake:cmd`.', 'utf8');
    const report = scanDocsDrift(tmpDir);
    assert.equal(report.ok, false);
    assert.equal(report.driftCount, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('huntFlakyTest rejects unsafe paths and confirms deterministic test stability', async () => {
  const bad = await huntFlakyTest(process.cwd(), '../package.json', 2);
  assert.equal(bad.ok, false);

  const good = await huntFlakyTest(process.cwd(), 'test/enterprise-governance.test.mjs', 2);
  assert.equal(good.ok, true);
  assert.equal(good.flaky, false);
  assert.equal(good.status, 'STABLE_PASS');
});

test('scanConfigDrift passes on repo and catches Docker/Compose/CI mismatches', () => {
  const live = scanConfigDrift(process.cwd());
  assert.equal(live.ok, true);
  assert.ok(live.filesChecked.includes('Dockerfile'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-cfg-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'Dockerfile'), 'FROM node:22-alpine\nCOPY package*.json ./\nEXPOSE 3333\n', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'docker-compose.yml'), 'services:\n  app:\n    ports:\n      - "8080:8080"\n', 'utf8');
    fs.writeFileSync(path.join(tmpDir, '.github', 'workflows', 'ci.yml'), 'steps:\n  - with:\n      node-version: 20\n', 'utf8');
    const report = scanConfigDrift(tmpDir);
    assert.equal(report.ok, false);
    const kinds = new Set(report.findings.map((f) => f.kind));
    assert.ok(kinds.has('DOCKER_ROOT_USER'));
    assert.ok(kinds.has('DOCKER_NO_HEALTHCHECK'));
    assert.ok(kinds.has('DOCKER_COPY_GLOB'));
    assert.ok(kinds.has('PORT_DRIFT'));
    assert.ok(kinds.has('NODE_VERSION_DRIFT'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('triageOvernightAlerts deduplicates noisy alert storms and generates runbook patch', () => {
  const live = triageOvernightAlerts(process.cwd());
  assert.equal(live.ok, true);

  const storm = [
    { source: 'worker', severity: 'ERROR', message: 'Redis timeout after 4120ms on shard 9912a8bc' },
    { source: 'worker', severity: 'ERROR', message: 'Redis timeout after 4580ms on shard deadbeef' },
    { source: 'worker', severity: 'ERROR', message: 'Redis timeout after 4910ms on shard 1234abcd' },
    { source: 'omega', severity: 'CRITICAL', message: 'SIGKILL received in cycle 02' }
  ];
  const triaged = triageOvernightAlerts(process.cwd(), storm);
  assert.equal(triaged.rawCount, 4);
  assert.equal(triaged.uniqueCount, 2);
  assert.equal(triaged.noiseReductionPct, 50);
  assert.ok(triaged.runbookPatch.includes('Overnight Alert Triage Runbook Patch'));
});

test('buildRemediationPack aggregates all 8 crews into GREEN PR handover markdown', () => {
  const pack = buildRemediationPack(process.cwd());
  assert.equal(pack.ok, true);
  assert.equal(pack.crewsCovered, 8);
  assert.equal(pack.status, 'GREEN_READY_TO_MERGE');
  assert.ok(pack.prMarkdown.includes('NightWatch Autonomous'));
  assert.ok(pack.prMarkdown.includes('npm run verify:cleanroom'));
});