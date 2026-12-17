import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SIX_HOUR_MS, evaluateSixHourWindow, runSixHourEnduranceLoop } from '../src/six-hour-guard.js';

describe('6-Hour Endurance Guard & Runner', () => {
  it('calculates 6-hour budget boundaries accurately', () => {
    assert.equal(SIX_HOUR_MS, 21_600_000);
    const start = 1_700_000_000_000;
    const mid = evaluateSixHourWindow({ startedAtMs: start, durationMs: SIX_HOUR_MS, deadlineMs: start + SIX_HOUR_MS }, start + 3 * 3600 * 1000);
    assert.equal(mid.elapsedRatio, 0.5);
    assert.equal(mid.expired, false);

    const end = evaluateSixHourWindow({ startedAtMs: start, durationMs: SIX_HOUR_MS, deadlineMs: start + SIX_HOUR_MS }, start + SIX_HOUR_MS);
    assert.equal(end.expired, true);
  });

  it('checkpoints progress, trips on consecutive failures, and finalizes a manifest', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nw-6h-'));
    try {
      let calls = 0;
      const res = await runSixHourEnduranceLoop({
        tasks: [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }, { id: '5' }],
        stateDir: tempDir,
        maxConsecutiveFailures: 2,
        runTaskFn: async (task) => {
          calls += 1;
          if (task.id === '2' || task.id === '3') {
            return new Promise((resolve) => setTimeout(resolve, 120));
          }
          return { id: task.id };
        },
        stepTimeoutMs: 20
      });

      assert.equal(calls, 3);
      assert.equal(res.stopReason, 'CONSECUTIVE_FAILURE_BREAKER');
      assert.equal(res.completedCount, 1);
      assert.equal(res.skippedCount, 4);
      assert.equal(existsSync(res.checkpointPath), true);
      assert.ok(res.manifest.digest);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
