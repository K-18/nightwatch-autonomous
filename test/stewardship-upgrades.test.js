import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeHotspotRadar } from '../src/hotspot-radar.js';
import { prefetchWarmWorktrees } from '../src/prefetch-worktree.js';
import { computeAdaptivePacing } from '../src/quota-pacer.js';

describe('Hot-Spot Radar, Speculative Prefetch & Adaptive Quota Pacer', () => {
  it('ranks high-fan-in, high-churn, and high-failure files at the top of the radar', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nw-radar-'));
    try {
      mkdirSync(join(tempDir, 'src'), { recursive: true });
      writeFileSync(join(tempDir, 'src', 'hub.js'), 'export const hub = () => "ok";\n', 'utf8');
      writeFileSync(join(tempDir, 'src', 'leaf.js'), 'export const leaf = () => "ok";\n', 'utf8');
      for (let i = 1; i <= 3; i += 1) {
        writeFileSync(
          join(tempDir, 'src', `caller${i}.js`),
          'import { hub } from "./hub.js";\nexport const run = () => hub();\n',
          'utf8'
        );
      }

      const ranked = computeHotspotRadar(tempDir, {
        churnByFile: { 'src/hub.js': 4, 'src/leaf.js': 0 },
        failuresByFile: { 'src/hub.js': 1, 'src/leaf.js': 0 },
        limit: 5
      });

      assert.equal(ranked[0].file, 'src/hub.js');
      assert.ok(ranked[0].fragilityScore > ranked[ranked.length - 1].fragilityScore);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('warms worktree items concurrently, isolates failures/timeouts, and caches ready items', async () => {
    const res = await prefetchWarmWorktrees(
      [
        { id: 't1', targetFile: 'src/a.js' },
        { id: 't2', targetFile: 'src/b.js' },
        { id: 't3', targetFile: 'src/c.js' }
      ],
      {
        maxConcurrency: 2,
        timeoutMs: 80,
        prepareItemFn: async (item) => {
          if (item.id === 't2') {
            await new Promise((r) => setTimeout(r, 250));
          }
          return { ready: true, branch: `wt/${item.id}` };
        }
      }
    );

    assert.equal(res.totalRequested, 3);
    assert.equal(res.warmedCount, 2);
    assert.equal(res.failedCount, 1);
    assert.ok(res.warmByKey.t1);
    assert.ok(res.warmByKey.t3);
    assert.equal(res.failures[0].key, 't2');
    assert.equal(res.failures[0].timedOut, true);
  });

  it('throttles burn rate and pauses below reserve quota floor', () => {
    const cruise = computeAdaptivePacing({
      remainingQuotaRatio: 0.9,
      windowElapsedRatio: 0.2,
      recentFailureRate: 0,
      remainingTasks: 4,
      baseDelayMs: 200,
      maxConcurrency: 3
    });
    assert.equal(cruise.allowExecution, true);
    assert.equal(cruise.mode, 'STEADY_CRUISE');

    const throttled = computeAdaptivePacing({
      remainingQuotaRatio: 0.25,
      windowElapsedRatio: 0.85,
      recentFailureRate: 0.5,
      remainingTasks: 5,
      baseDelayMs: 200,
      maxDelayMs: 5000,
      maxConcurrency: 3
    });
    assert.equal(throttled.allowExecution, true);
    assert.equal(throttled.recommendedConcurrency, 1);
    assert.ok(throttled.recommendedDelayMs > cruise.recommendedDelayMs);

    const paused = computeAdaptivePacing({
      remainingQuotaRatio: 0.15,
      windowElapsedRatio: 0.5,
      remainingTasks: 3,
      reserveFloorRatio: 0.2
    });
    assert.equal(paused.allowExecution, false);
    assert.equal(paused.mode, 'QUOTA_CONSERVATION');
  });
});
