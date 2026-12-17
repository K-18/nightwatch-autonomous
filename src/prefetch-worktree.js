import { nightwatchBus } from './event-bus.js';
import { runWithWallClockTimeout } from './timeout-guard.js';

export async function prefetchWarmWorktrees(
  items = [],
  {
    maxConcurrency = 2,
    timeoutMs = 10_000,
    prepareItemFn = async (item) => ({ warmed: true, itemId: item?.id || item?.targetFile || 'item' })
  } = {}
) {
  const list = Array.isArray(items) ? items : [];
  const concurrency = Math.max(1, Math.min(8, Number(maxConcurrency) || 2));
  const warmCache = new Map();
  const failures = [];

  let cursor = 0;

  async function workerSlot() {
    while (cursor < list.length) {
      const idx = cursor;
      cursor += 1;
      const item = list[idx];
      const key = String(item?.id || item?.targetFile || `task-${idx}`);

      nightwatchBus.emitStage('prefetch:started', { key, index: idx });
      try {
        const outcome = await runWithWallClockTimeout(
          async ({ signal }) => prepareItemFn(item, { index: idx, signal }),
          { timeoutMs, label: `prefetch:${key}` }
        );

        if (outcome.timedOut) {
          const errMsg = outcome.error || `Prefetch timed out for ${key}`;
          failures.push({ key, reason: errMsg, timedOut: true });
          nightwatchBus.emitStage('prefetch:failed', { key, reason: errMsg, timedOut: true });
          continue;
        }

        const record = {
          key,
          item,
          warmedAt: new Date().toISOString(),
          meta: outcome.value ?? { warmed: true }
        };
        warmCache.set(key, record);
        nightwatchBus.emitStage('prefetch:ready', { key });
      } catch (err) {
        const reason = err?.message || String(err);
        failures.push({ key, reason, timedOut: false });
        nightwatchBus.emitStage('prefetch:failed', { key, reason, timedOut: false });
      }
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, Math.max(1, list.length)) }, () => workerSlot());
  await Promise.all(runners);

  return {
    totalRequested: list.length,
    warmedCount: warmCache.size,
    failedCount: failures.length,
    warmByKey: Object.fromEntries(warmCache.entries()),
    failures
  };
}
