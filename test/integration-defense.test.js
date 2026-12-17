import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nightwatchBus } from '../src/event-bus.js';
import { runInWorkerThread } from '../src/worker-pool.js';
import { evaluateDefenseGuard } from '../src/defense-guard.js';
import { runIntegratedShiftCycle } from '../src/shift.js';

describe('Event Bus, Worker Pool, Defense Guard & Integrated Shift Cycle', () => {
  it('emits structured stage events and supports worker thread execution', async () => {
    const ev = nightwatchBus.emitStage('test:ping', { ok: true });
    assert.equal(ev.stage, 'test:ping');
    assert.ok(nightwatchBus.getHistory('test:ping').length >= 1);

    const workerRes = await runInWorkerThread(
      "const { parentPort, workerData } = require('node:worker_threads'); parentPort.postMessage({ sum: workerData.a + workerData.b });",
      { workerData: { a: 4, b: 6 }, timeoutMs: 3000 }
    );
    assert.equal(workerRes.sum, 10);
  });

  it('blocks protected paths, dangerous diff patterns, and trips circuit breaker on repeated failures', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nw-def-'));
    try {
      mkdirSync(join(tempDir, 'src'), { recursive: true });
      writeFileSync(join(tempDir, 'src', 'strings.js'), 'export const s = 1;\n', 'utf8');

      const protectedCheck = evaluateDefenseGuard({
        rootDir: tempDir,
        touchedFiles: ['src/wal.js'],
        diffText: '+ const x = 1;'
      });
      assert.equal(protectedCheck.allowed, false);
      assert.equal(protectedCheck.shouldRollback, true);

      const dangerousCheck = evaluateDefenseGuard({
        rootDir: tempDir,
        touchedFiles: ['src/strings.js'],
        diffText: '+ eval("1+1")'
      });
      assert.equal(dangerousCheck.allowed, false);

      const circuitCheck = evaluateDefenseGuard({
        rootDir: tempDir,
        touchedFiles: ['src/strings.js'],
        diffText: '+ const safe = true;',
        consecutiveFailures: 3,
        failureTripThreshold: 3
      });
      assert.equal(circuitCheck.circuitTripped, true);
      assert.equal(circuitCheck.allowed, false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('integrates sentinel, defense guard, event bus, and tirion bridge in one shift cycle', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nw-int-'));
    try {
      mkdirSync(join(tempDir, 'src'), { recursive: true });
      writeFileSync(join(tempDir, 'src', 'strings.js'), 'export const norm = (v) => String(v).trim();\n', 'utf8');

      const result = await runIntegratedShiftCycle({
        rootDir: tempDir,
        workspaceDir: tempDir,
        issue: { component: 'src/strings.js', rule: 'javascript:S2871', message: 'Normalize input' },
        touchedFiles: ['src/strings.js'],
        diffText: '+ export const norm = (v) => String(v ?? "").trim();',
        candidates: [{ id: 'candidate-a', strategy: 'surgical-fix', approach: 'nullish trim' }],
        evaluateCandidate: async () => ({ testsPassed: true, sonarIssuesResolved: 1, complexityDelta: 0, diffLines: 2 })
      });

      assert.equal(result.blocked, false);
      assert.ok(result.patch?.winner);
      assert.ok(result.events.some((e) => e.stage === 'sentinel:done'));
      assert.ok(result.events.some((e) => e.stage === 'tirion:done'));
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
