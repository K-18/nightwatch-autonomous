import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeAdaptivePacing } from './quota-pacer.js';
import { runWithWallClockTimeout } from './timeout-guard.js';
import { createRunManifest, recordToolCall, finalizeRunManifest } from './audit-manifest.js';

export const SIX_HOUR_MS = 6 * 60 * 60 * 1000;

export function createSixHourBudget({
  durationMs = SIX_HOUR_MS,
  startedAtMs = Date.now(),
  maxConsecutiveFailures = 4,
  checkpointEveryTasks = 3
} = {}) {
  const safeDurationMs = Math.max(1000, Number(durationMs) || SIX_HOUR_MS);
  const safeStartedAtMs = Number.isFinite(Number(startedAtMs)) ? Number(startedAtMs) : Date.now();
  return {
    startedAtMs: safeStartedAtMs,
    durationMs: safeDurationMs,
    deadlineMs: safeStartedAtMs + safeDurationMs,
    maxConsecutiveFailures: Math.max(1, Math.floor(Number(maxConsecutiveFailures) || 4)),
    checkpointEveryTasks: Math.max(1, Math.floor(Number(checkpointEveryTasks) || 3))
  };
}

export function evaluateSixHourWindow(budget, nowMs = Date.now()) {
  const elapsedMs = Math.max(0, nowMs - budget.startedAtMs);
  const remainingMs = Math.max(0, budget.deadlineMs - nowMs);
  const elapsedRatio = Math.max(0, Math.min(1, elapsedMs / budget.durationMs));
  return {
    elapsedMs,
    remainingMs,
    elapsedRatio,
    expired: remainingMs <= 0
  };
}

export function writeEnduranceCheckpoint(stateDir, payload) {
  mkdirSync(stateDir, { recursive: true });
  const checkpointPath = join(stateDir, 'six-hour-checkpoint.json');
  const record = {
    updatedAt: new Date().toISOString(),
    ...payload
  };
  writeFileSync(checkpointPath, JSON.stringify(record, null, 2), 'utf8');
  return checkpointPath;
}

export async function runSixHourEnduranceLoop({
  tasks = [],
  stateDir = join(process.cwd(), 'state', 'six-hour'),
  durationMs = SIX_HOUR_MS,
  startedAtMs = Date.now(),
  remainingQuotaRatio = 1,
  maxConsecutiveFailures = 4,
  stepTimeoutMs = 30_000,
  runTaskFn = async (task) => ({ ok: true, task }),
  sleepFn = async () => {}
} = {}) {
  const budget = createSixHourBudget({ durationMs, startedAtMs, maxConsecutiveFailures });
  const manifest = createRunManifest({
    shiftId: `six-hour-${new Date(budget.startedAtMs).toISOString().replace(/[:.]/g, '-')}`,
    workspaceDir: stateDir,
    dryRun: false
  });

  const completed = [];
  const skipped = [];
  let consecutiveFailures = 0;
  let stopReason = 'COMPLETED_QUEUE';
  let currentNowMs = budget.startedAtMs;

  for (let i = 0; i < tasks.length; i += 1) {
    const task = tasks[i];
    const remainingTasks = tasks.length - i;
    const win = evaluateSixHourWindow(budget, currentNowMs);

    if (win.expired) {
      stopReason = 'SIX_HOUR_WINDOW_EXPIRED';
      skipped.push({ task, reason: stopReason });
      continue;
    }

    if (consecutiveFailures >= budget.maxConsecutiveFailures) {
      stopReason = 'CONSECUTIVE_FAILURE_BREAKER';
      skipped.push({ task, reason: stopReason });
      continue;
    }

    const recentFailureRate = i === 0 ? 0 : Math.min(1, consecutiveFailures / Math.max(1, i));
    const pacing = computeAdaptivePacing({
      remainingQuotaRatio,
      windowElapsedRatio: win.elapsedRatio,
      recentFailureRate,
      remainingTasks
    });

    if (!pacing.allowExecution) {
      stopReason = pacing.mode;
      skipped.push({ task, reason: pacing.mode });
      continue;
    }

    if (pacing.recommendedDelayMs > 0) {
      const waitMs = Math.min(pacing.recommendedDelayMs, win.remainingMs);
      if (waitMs > 0) {
        await sleepFn(waitMs);
        currentNowMs += waitMs;
      }
    }

    const stepStart = Date.now();
    const outcome = await runWithWallClockTimeout(
      async ({ signal }) => runTaskFn(task, { index: i, pacing, signal }),
      { timeoutMs: stepTimeoutMs, label: `six-hour-task-${i}` }
    );

    if (outcome.timedOut) {
      consecutiveFailures += 1;
      recordToolCall(manifest, {
        tool: 'six-hour-task',
        command: String(task?.id || task?.targetFile || `task-${i}`),
        exitCode: 124,
        durationMs: Date.now() - stepStart,
        outputSummary: outcome.error || 'timed out'
      });
      skipped.push({ task, reason: 'TIMEOUT' });
    } else {
      consecutiveFailures = 0;
      recordToolCall(manifest, {
        tool: 'six-hour-task',
        command: String(task?.id || task?.targetFile || `task-${i}`),
        exitCode: 0,
        durationMs: Date.now() - stepStart,
        outputSummary: 'ok'
      });
      completed.push({ task, value: outcome.value, pacing });
    }

    if ((i + 1) % budget.checkpointEveryTasks === 0 || i === tasks.length - 1) {
      writeEnduranceCheckpoint(stateDir, {
        shiftId: manifest.shiftId,
        processedIndex: i,
        completedCount: completed.length,
        skippedCount: skipped.length,
        consecutiveFailures,
        elapsedMs: evaluateSixHourWindow(budget, currentNowMs).elapsedMs
      });
    }
  }

  const finalizedManifest = finalizeRunManifest(manifest);
  const checkpointPath = writeEnduranceCheckpoint(stateDir, {
    shiftId: finalizedManifest.shiftId,
    status: 'FINISHED',
    stopReason,
    completedCount: completed.length,
    skippedCount: skipped.length,
    manifestDigest: finalizedManifest.digest
  });

  return {
    stopReason,
    completedCount: completed.length,
    skippedCount: skipped.length,
    completed,
    skipped,
    checkpointPath,
    manifest: finalizedManifest
  };
}
