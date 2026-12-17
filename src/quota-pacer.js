function clamp01(val, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

export function computeAdaptivePacing({
  remainingQuotaRatio = 1,
  windowElapsedRatio = 0,
  recentFailureRate = 0,
  remainingTasks = 1,
  baseDelayMs = 250,
  maxDelayMs = 15_000,
  maxConcurrency = 3,
  reserveFloorRatio = 0.2
} = {}) {
  const quotaRatio = clamp01(remainingQuotaRatio, 1);
  const elapsedRatio = clamp01(windowElapsedRatio, 0);
  const failureRate = clamp01(recentFailureRate, 0);
  const reserveFloor = clamp01(reserveFloorRatio, 0.2);
  const tasksLeft = Math.max(0, Math.floor(Number(remainingTasks) || 0));
  const safeBaseDelay = Math.max(0, Number(baseDelayMs) || 0);
  const safeMaxDelay = Math.max(safeBaseDelay, Number(maxDelayMs) || 15_000);
  const safeMaxConc = Math.max(1, Number(maxConcurrency) || 3);

  if (tasksLeft === 0) {
    return {
      allowExecution: false,
      recommendedConcurrency: 0,
      recommendedDelayMs: 0,
      mode: 'IDLE_COMPLETE',
      reason: 'No remaining tasks in queue'
    };
  }

  if (quotaRatio <= reserveFloor) {
    return {
      allowExecution: false,
      recommendedConcurrency: 0,
      recommendedDelayMs: safeMaxDelay,
      mode: 'QUOTA_CONSERVATION',
      reason: `Remaining quota (${Math.round(quotaRatio * 100)}%) at or below reserve floor (${Math.round(reserveFloor * 100)}%)`
    };
  }

  const remainingWindowRatio = Math.max(0.05, 1 - elapsedRatio);
  const burnPressure = quotaRatio / remainingWindowRatio;

  let delayMultiplier = 1;
  if (burnPressure < 0.75) {
    // Burning faster than remaining time window -> stretch delay to conserve quota
    delayMultiplier = Math.min(12, 1.5 / Math.max(0.15, burnPressure));
  } else if (burnPressure > 1.5 && failureRate < 0.2) {
    // Plenty of quota headroom and low failures -> keep cadence brisk
    delayMultiplier = 0.5;
  }

  if (failureRate >= 0.4) {
    delayMultiplier *= 2;
  }

  const recommendedDelayMs = Math.max(
    0,
    Math.min(safeMaxDelay, Math.round(safeBaseDelay * delayMultiplier))
  );

  let recommendedConcurrency = safeMaxConc;
  if (quotaRatio < 0.35 || failureRate >= 0.4) {
    recommendedConcurrency = 1;
  } else if (quotaRatio < 0.6 || failureRate >= 0.2) {
    recommendedConcurrency = Math.max(1, Math.min(safeMaxConc, 2));
  }

  return {
    allowExecution: true,
    recommendedConcurrency,
    recommendedDelayMs,
    mode: burnPressure < 0.75 ? 'PACE_THROTTLED' : 'STEADY_CRUISE',
    burnPressure: Number(burnPressure.toFixed(2)),
    reason: `quota=${Math.round(quotaRatio * 100)}%, elapsed=${Math.round(elapsedRatio * 100)}%, failureRate=${Math.round(failureRate * 100)}%`
  };
}
