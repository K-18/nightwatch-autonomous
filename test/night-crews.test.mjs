import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanDocsDrift } from '../src/docs-drift-checker.js';
import { huntFlakyTest } from '../src/flaky-test-hunter.js';
import { scanConfigDrift } from '../src/config-drift-checker.js';
import { triageOvernightAlerts } from '../src/alert-triage-desk.js';
import { triageGitHubIssues } from '../src/issue-triage-desk.js';
import { runAutonomousCrewMission, verifyMissionChain } from '../src/crew-orchestrator.js';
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

test('scanConfigDrift audits Docker, Compose, CI, Kubernetes and Terraform deeply', () => {
  const live = scanConfigDrift(process.cwd());
  assert.equal(live.ok, true);
  assert.ok(live.filesChecked.includes('Dockerfile'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-cfg-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.github', 'workflows'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'k8s'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'terraform'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'Dockerfile'), 'FROM node:22-alpine\nCOPY package*.json ./\nEXPOSE 3333\n', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'docker-compose.yml'), 'services:\n  app:\n    ports:\n      - "8080:8080"\n', 'utf8');
    fs.writeFileSync(path.join(tmpDir, '.github', 'workflows', 'ci.yml'), 'steps:\n  - with:\n      node-version: 20\n', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'k8s', 'deployment.yaml'), 'kind: Deployment\nimage: app:latest\nprivileged: true\ncontainerPort: 9090\n', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'terraform', 'main.tf'), 'provider "aws" {}\ncidr_blocks = ["0.0.0.0/0"]\nencrypted = false\n', 'utf8');

    const report = scanConfigDrift(tmpDir);
    assert.equal(report.ok, false);
    const kinds = new Set(report.findings.map((f) => f.kind));
    assert.ok(kinds.has('DOCKER_ROOT_USER'));
    assert.ok(kinds.has('PORT_DRIFT'));
    assert.ok(kinds.has('NODE_VERSION_DRIFT'));
    assert.ok(kinds.has('K8S_FLOATING_TAG'));
    assert.ok(kinds.has('K8S_PRIVILEGED_CONTAINER'));
    assert.ok(kinds.has('K8S_PORT_DRIFT'));
    assert.ok(kinds.has('TF_OPEN_CIDR'));
    assert.ok(kinds.has('TF_UNENCRYPTED_STORAGE'));
    assert.ok(kinds.has('TF_UNPINNED_PROVIDER'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('triageOvernightAlerts deduplicates noisy alert storms and generates runbook patch', () => {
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

test('triageGitHubIssues auto-labels, spots duplicates, localizes files and extracts repro commands', () => {
  const issues = [
    { id: 10, title: 'Docs scanner crash on broken link', body: 'Bug in src/docs-drift-checker.js repro via test/night-crews.test.mjs' },
    { id: 11, title: 'Docs scanner crash on broken link again', body: 'Bug in src/docs-drift-checker.js repro via test/night-crews.test.mjs' },
    { id: 12, title: 'HMAC token auth bypass concern', body: 'Security audit on src/enterprise-governance.js' }
  ];
  const res = triageGitHubIssues(process.cwd(), issues);
  assert.equal(res.issueCount, 3);
  assert.equal(res.duplicatesFound, 1);
  assert.equal(res.issues[1].duplicateOf, 10);
  assert.equal(res.issues[0].simpleFixEligible, true);
  assert.equal(res.issues[0].reproCommand, 'node --test test/night-crews.test.mjs');
  assert.equal(res.issues[2].simpleFixEligible, false);
});

test('runAutonomousCrewMission correlates cross-crew findings, seals SHA-256 chain and detects tampering', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-mission-test-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }), 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'README.md'), 'See [Missing](./docs/NOPE.md)', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'Dockerfile'), 'FROM node:22-alpine\nEXPOSE 3333\n', 'utf8');

    const m1 = await runAutonomousCrewMission(tmpDir, {
      operator: 'sre-lead',
      issues: [{ id: 7, title: 'Docker root user and README docs broken', body: 'Fix README.md and Dockerfile infra issue' }]
    });
    assert.equal(m1.crewsExecuted, 9);
    assert.ok(m1.correlations.length >= 1);
    assert.ok(m1.dispatchPlan.jobs.length >= 2);
    assert.equal(m1.missionChain.ok, true);

    const m2 = await runAutonomousCrewMission(tmpDir, { operator: 'sre-lead' });
    assert.equal(m2.receipt.prevHash, m1.receipt.hash);
    assert.equal(verifyMissionChain(tmpDir).ok, true);

    // Tamper with mission chain and confirm SHA-256 check catches it
    const mp = path.join(tmpDir, '.nightwatch-state', 'crew-missions.jsonl');
    fs.writeFileSync(mp, fs.readFileSync(mp, 'utf8').replace('sre-lead', 'attacker'), 'utf8');
    assert.equal(verifyMissionChain(tmpDir).ok, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildRemediationPack aggregates all 9 crews into GREEN PR handover markdown', () => {
  const pack = buildRemediationPack(process.cwd());
  assert.equal(pack.ok, true);
  assert.equal(pack.crewsCovered, 9);
  assert.equal(pack.status, 'GREEN_READY_TO_MERGE');
  assert.ok(pack.prMarkdown.includes('9-Crew Telemetry Summary'));
  assert.ok(pack.prMarkdown.includes('npm run verify:cleanroom'));
});