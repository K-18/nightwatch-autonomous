const BREAKER_REASONS = new Set(['TIME_BUDGET_REACHED', 'CIRCUIT_BREAKER_TRIPPED']);
const cycleOf = (id) => Number((/^cycle-(\d+)-/.exec(id) || [])[1] || 0);

// Rebuild handover state from checkpoint results so kill + --resume loses nothing.
export function rebuildShiftState(results = {}) {
  const entries = Object.entries(results || {}).sort((a, b) => cycleOf(a[0]) - cycleOf(b[0]));
  const coffeeItems = [];
  let consecutiveFailures = 0;
  let stopReason = 'COMPLETED_SHIFT';

  for (const [id, r] of entries) {
    if (!r || typeof r !== 'object') continue;
    if (r.skipped && BREAKER_REASONS.has(r.reason)) stopReason = r.reason;
    if (!/^cycle-\d+-tirion-patch$/.test(id)) continue;
    if (r.coffee) coffeeItems.push({ ...r.coffee });
    if (r.skipped || r.skippedByMemory || r.skippedDirtyTree) continue;
    if (r.applied === true) consecutiveFailures = 0;
    else if (r.applied === false) consecutiveFailures += 1;
  }
  return { coffeeItems, consecutiveFailures, stopReason };
}