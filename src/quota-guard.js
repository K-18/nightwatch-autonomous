import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const HOUR_MS = 60 * 60 * 1000;

export class QuotaCircuitBreaker {
  constructor(options = {}) {
    this.hourlyBudget = options.hourlyBudget ?? 100;
    this.thresholdRatio = options.thresholdRatio ?? 0.2; // <20% remaining triggers maintenance mode
    this.windowMs = options.windowMs ?? HOUR_MS;
    this.statusFile = options.statusFile || join(process.cwd(), 'STATUS.md');
    this.nowFn = options.nowFn || (() => Date.now());
    this.usageEvents = []; // { ts, units }
  }

  _pruneOldEvents(now) {
    const cutoff = now - this.windowMs;
    this.usageEvents = this.usageEvents.filter((ev) => ev.ts > cutoff);
  }

  recordUsage(units = 1) {
    const now = this.nowFn();
    this._pruneOldEvents(now);
    const safeUnits = Math.max(0, Number(units) || 0);
    if (safeUnits > 0) {
      this.usageEvents.push({ ts: now, units: safeUnits });
    }
    return this.getStatus();
  }

  getStatus() {
    const now = this.nowFn();
    this._pruneOldEvents(now);
    const used = this.usageEvents.reduce((sum, ev) => sum + ev.units, 0);
    const remaining = Math.max(0, this.hourlyBudget - used);
    const remainingRatio = this.hourlyBudget > 0 ? remaining / this.hourlyBudget : 0;
    const maintenanceMode = remainingRatio < this.thresholdRatio;

    return {
      hourlyBudget: this.hourlyBudget,
      used,
      remaining,
      remainingRatio,
      thresholdRatio: this.thresholdRatio,
      maintenanceMode,
      statusLine: maintenanceMode
        ? 'Adaptive throttle engaged - 0 tokens wasted'
        : 'Normal autonomous mode'
    };
  }

  writeStatusReport(extra = {}) {
    const status = this.getStatus();
    mkdirSync(dirname(this.statusFile), { recursive: true });
    const lines = [
      '# NightWatch Live Heartbeat',
      '',
      `- **Updated At:** ${new Date(this.nowFn()).toISOString()}`,
      `- **Mode:** ${status.maintenanceMode ? 'Local-Only Maintenance Mode' : 'Full Autonomous Mode'}`,
      `- **Hourly Quota Headroom:** ${status.remaining}/${status.hourlyBudget} (${Math.round(status.remainingRatio * 100)}%)`,
      `- **Throttle Status:** ${status.statusLine}`,
      ...(extra.note ? [`- **Note:** ${extra.note}`] : []),
      ''
    ];
    writeFileSync(this.statusFile, lines.join('\n'), 'utf8');
    return status;
  }
}

export function createQuotaCircuitBreaker(options = {}) {
  return new QuotaCircuitBreaker(options);
}
