import crypto from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/* NIGHTWATCH_RESUME_INTEGRITY_V3 */
function computeCheckpointHash(state) {
  const payload = JSON.stringify({
    shiftId: state.shiftId,
    totalSteps: state.totalSteps,
    completedStepIds: state.completedStepIds || [],
    status: state.status
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function atomicWriteJson(filePath, data) {
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  renameSync(tmpPath, filePath);
}

export function appendShiftLog(logPath, message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  appendFileSync(logPath, line, 'utf8');
  return line;
}

export function findLatestIncompleteShift(runsDir) {
  if (!existsSync(runsDir)) return null;
  const entries = readdirSync(runsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => b.localeCompare(a));

  for (const dirName of entries) {
    const cpPath = join(runsDir, dirName, 'checkpoint.json');
    if (!existsSync(cpPath)) continue;
    try {
      const cp = JSON.parse(readFileSync(cpPath, 'utf8'));
      if (cp.status !== 'COMPLETED') {
        return { shiftId: cp.shiftId || dirName, checkpointPath: cpPath, checkpoint: cp };
      }
    } catch {
      // Ignore malformed checkpoint directories
    }
  }
  return null;
}

/**
 * Executes an ordered list of steps with crash-safe atomic checkpointing.
 * If the process is killed mid-run and restarted with the same shiftId (or autoResume),
 * already-completed steps are skipped and execution resumes at the exact next step.
 */
export async function runResumableShift({
  runsDir,
  shiftId,
  steps = [],
  autoResume = false,
  executeStepFn
}) {
  mkdirSync(runsDir, { recursive: true });

  let resolvedShiftId = shiftId;
  if (!resolvedShiftId && autoResume) {
    const found = findLatestIncompleteShift(runsDir);
    if (found) resolvedShiftId = found.shiftId;
  }
  if (!resolvedShiftId) {
    resolvedShiftId = `shift-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  }

  const shiftDir = join(runsDir, resolvedShiftId);
  mkdirSync(shiftDir, { recursive: true });

  const checkpointPath = join(shiftDir, 'checkpoint.json');
  const logPath = join(shiftDir, 'shift.log');

  let state;
  let resumed = false;

  if (existsSync(checkpointPath)) {
    state = JSON.parse(readFileSync(checkpointPath, 'utf8'));
    if (state.checkpointHash && state.checkpointHash !== computeCheckpointHash(state)) {
      appendShiftLog(logPath, `INTEGRITY_MISMATCH shift=${resolvedShiftId} resetting_unverified_steps=true`);
      state.completedStepIds = [];
    }
    if (state.inFlightStep && Array.isArray(state.completedStepIds)) {
      state.completedStepIds = state.completedStepIds.filter((id) => id !== state.inFlightStep);
      if (state.results && Object.hasOwn(state.results, state.inFlightStep)) {
        delete state.results[state.inFlightStep];
      }
    }
    state.restartsCount = (state.restartsCount || 0) + 1;
    /* NIGHTWATCH_DEEP_PTP_V2 */
    const prevInFlight = state.inFlightStep || null;
    if (prevInFlight) {
      appendShiftLog(logPath, `CRASH_RECOVERY shift=${resolvedShiftId} interrupted_step=${prevInFlight} skipping_completed=${(state.completedStepIds || []).length}`);
    }
    state.inFlightStep = null;
    state.status = 'RUNNING';
    state.totalSteps = steps.length;
    state.lastUpdatedAt = new Date().toISOString();
    resumed = true;
    appendShiftLog(
      logPath,
      `RESUMED shift=${resolvedShiftId} restart=#${state.restartsCount} completed=${state.completedStepIds.length}/${steps.length}`
    );
  } else {
    state = {
      shiftId: resolvedShiftId,
      status: 'RUNNING',
      startedAt: new Date().toISOString(),
      lastUpdatedAt: new Date().toISOString(),
      restartsCount: 0,
      totalSteps: steps.length,
      completedStepIds: [],
      results: {}
    };
    appendShiftLog(logPath, `STARTED shift=${resolvedShiftId} totalSteps=${steps.length}`);
  }

  state.checkpointHash = computeCheckpointHash(state); atomicWriteJson(checkpointPath, state);

  const executedThisRun = [];

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    const stepId = step.id || `step-${i + 1}`;
    const label = `${i + 1}/${steps.length}`;
    if (!state.completedStepIds.includes(stepId)) {
      state.inFlightStep = stepId;
      state.lastUpdatedAt = new Date().toISOString();
      state.checkpointHash = computeCheckpointHash(state); atomicWriteJson(checkpointPath, state);
    }

    if (state.completedStepIds.includes(stepId)) {
      appendShiftLog(logPath, `SKIPPED step=${stepId} (${label}) already_completed=true`);
      continue;
    }

    appendShiftLog(logPath, `RUNNING step=${stepId} (${label}) agent=${step.agent || 'nightwatch'}`);
    const result = await executeStepFn(step, i, state);

    executedThisRun.push(stepId);
    state.completedStepIds.push(stepId);
    state.results[stepId] = result ?? { ok: true };
    state.inFlightStep = null;
    state.lastUpdatedAt = new Date().toISOString();
    state.checkpointHash = computeCheckpointHash(state); atomicWriteJson(checkpointPath, state);
    appendShiftLog(logPath, `COMPLETED step=${stepId} (${label}) saved_checkpoint=true`);
  }

  state.status = 'COMPLETED';
  state.completedAt = new Date().toISOString();
  state.lastUpdatedAt = state.completedAt;
  state.checkpointHash = computeCheckpointHash(state); atomicWriteJson(checkpointPath, state);
  appendShiftLog(
    logPath,
    `FINISHED shift=${resolvedShiftId} status=COMPLETED restarts=${state.restartsCount}`
  );

  return {
    shiftId: resolvedShiftId,
    resumed,
    restartsCount: state.restartsCount,
    executedThisRun,
    completedStepIds: state.completedStepIds,
    checkpointPath,
    logPath,
    status: state.status
  };
}
