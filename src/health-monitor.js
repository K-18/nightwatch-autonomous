import { monitorEventLoopDelay } from 'node:perf_hooks';
import { appendWal, writeCheckpoint, DEFAULT_STATE_DIR } from './wal.js';

export const EXIT_CODE_RECYCLE = 75;
export const DEFAULT_MAX_RSS_BYTES = 512 * 1024 * 1024; // 512 MB
export const DEFAULT_MAX_LAG_MS = 1000; // 1000 ms
export const DEFAULT_INTERVAL_MS = 1000;

/**
 * Checks whether current process metrics exceed health limits.
 * @param {{ rss: number, lagMs: number }} metrics
 * @param {{ maxRssBytes: number, maxLagMs: number }} limits
 * @returns {string|null} Violation message or null if within limits.
 */
export function evaluateHealthLimits(metrics, limits) {
  if (metrics.rss > limits.maxRssBytes) {
    return `RSS memory threshold exceeded: ${metrics.rss} > ${limits.maxRssBytes}`;
  }
  if (metrics.lagMs > limits.maxLagMs) {
    return `Event-loop lag threshold exceeded: ${metrics.lagMs.toFixed(2)}ms > ${limits.maxLagMs}ms`;
  }
  return null;
}

/**
 * Measures current process RSS and average event loop lag in milliseconds.
 * @param {import('node:perf_hooks').IntervalHistogram} [histogram]
 * @returns {{ rss: number, lagMs: number }}
 */
export function sampleMetrics(histogram) {
  const rss = process.memoryUsage().rss;
  let lagMs = 0;
  if (histogram && histogram.mean) {
    lagMs = histogram.mean / 1_000_000;
  }
  return { rss, lagMs };
}

/**
 * Initiates the health monitor loop.
 * Triggers clean exit with code 75 (RECYCLE_RESTART) after checkpointing if thresholds are violated.
 * @param {object} [options]
 * @param {number} [options.maxRssBytes]
 * @param {number} [options.maxLagMs]
 * @param {number} [options.intervalMs]
 * @param {string} [options.stateDir]
 * @param {() => void} [options.onRecycle]
 * @returns {{ stop: () => void, checkHealth: () => { ok: boolean, violation: string|null, metrics: { rss: number, lagMs: number } } }}
 */
export function startHealthMonitor(options = {}) {
  const maxRssBytes = options.maxRssBytes ?? DEFAULT_MAX_RSS_BYTES;
  const maxLagMs = options.maxLagMs ?? DEFAULT_MAX_LAG_MS;
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const stateDir = options.stateDir ?? DEFAULT_STATE_DIR;
  const onRecycle = options.onRecycle ?? (() => process.exit(EXIT_CODE_RECYCLE));

  const histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();

  let timer = null;

  function checkHealth() {
    const metrics = sampleMetrics(histogram);
    const violation = evaluateHealthLimits(metrics, { maxRssBytes, maxLagMs });
    if (violation) {
      appendWal(stateDir, 'HEALTH_RECYCLE_TRIGGERED', { violation, metrics });
      writeCheckpoint(stateDir, {
        status: 'RECYCLE_PENDING',
        violation,
        metrics,
        timestamp: new Date().toISOString()
      });
      onRecycle();
      return { ok: false, violation, metrics };
    }
    return { ok: true, violation: null, metrics };
  }

  timer = setInterval(checkHealth, intervalMs);
  if (timer.unref) {
    timer.unref();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    histogram.disable();
  }

  return { stop, checkHealth };
}
