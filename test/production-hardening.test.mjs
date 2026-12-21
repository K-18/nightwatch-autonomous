import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendChainedJsonl, verifyChainedJsonl, withStateLock, ensureStateDir } from '../src/state-store.js';
import { executeAutonomousRemediation } from '../src/crew-executor.js';
import { runAutonomousCrewMission } from '../src/crew-orchestrator.js';

test('atomic state-store handles 20 concurrent chained writes with zero race corruption and recovers stale locks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-lock-test-'));
  try {
    // Plant a stale lockfile and confirm automatic recovery
    const lockPath = path.join(ensureStateDir(tmpDir), 'race.jsonl.lock');
    fs.writeFileSync(lockPath, JSON.stringify({ pid: 999999, ts: 1 }), 'utf8');
    const past = new Date(Date.now() - 10000);
    fs.utimesSync(lockPath, past, past);

    const tasks = Array.from({ length: 20 }, (_, idx) =>
      Promise.resolve().then(() =>
        appendChainedJsonl(tmpDir, 'race.jsonl', (seq, prevHash) => ({ seq, idx, prevHash }))
      )
    );
    await Promise.all(tasks);

    const check = verifyChainedJsonl(tmpDir, 'race.jsonl');
    assert.equal(check.ok, true);
    assert.equal(check.count, 20);
    assert.equal(withStateLock(tmpDir, 'smoke', () => 'OK'), 'OK');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('unfamiliar polyglot monorepo benchmark: 9-crew mission + closed-loop auto-remediation reduces drift to 0', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-polyglot-bench-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.github', 'workflows'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }), 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'README.md'), '# Third-Party Service\nRun `npm run test`', 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'Dockerfile'), 'FROM node:22-alpine\nCOPY package*.json ./\nEXPOSE 3333\n', 'utf8');
    fs.writeFileSync(path.join(tmpDir, '.github', 'workflows', 'ci.yml'), 'steps:\n  - with:\n      node-version: 22\n', 'utf8');

    const mission = await runAutonomousCrewMission(tmpDir, {
      operator: 'bench-sre',
      issues: [{ id: 1, title: 'Docker root user security alert', body: 'Fix Dockerfile infra config' }]
    });
    assert.equal(mission.crewsExecuted, 9);
    assert.ok(mission.crews.configDrift.driftCount >= 3);

    const dry = executeAutonomousRemediation(tmpDir, { dryRun: true });
    assert.equal(dry.ok, true);
    assert.equal(dry.appliedFixes.length, 3);

    const live = executeAutonomousRemediation(tmpDir, { dryRun: false });
    assert.equal(live.ok, true);
    assert.equal(live.beforeDrift, 3);
    assert.equal(live.afterDrift, 0);
    assert.equal(live.verifiedReduction, 3);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});