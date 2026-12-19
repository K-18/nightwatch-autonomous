import fs from 'node:fs';
import path from 'node:path';

export const STATE_AUTHORITY_CONTRACT = Object.freeze({
  schemaVersion: 'nightwatch-state-authority-v1',
  precedence: [
    'tier1:FileWorkflowRunStore (encrypted intra-cycle step checkpoints & typed handoffs)',
    'tier2:FileDurableRunStore (authoritative shift lifecycle & completed cycle ledger)',
    'tier3:checkpoint.json (derived read-model projection reconciled from tier2 on boot)'
  ]
});

export function getOmegaCrewDescriptor() {
  return {
    workflowId: 'nightwatch-6h-autonomous-shift',
    agentCount: 5,
    stepIds: [
      'sonar-live-poll',
      'omega-memory-triage',
      'tirion-fixer',
      'worktree-sonar-verifier',
      'ollie-handover-seal'
    ],
    handoffSchema: 'nightwatch-handoff-v1',
    stateAuthority: STATE_AUTHORITY_CONTRACT,
    durableWorkflowStore: true,
    stores: {
      workflowRunStore: 'FileWorkflowRunStore (AES-256-GCM sync checkpoints)',
      durableRunStore: 'FileDurableRunStore',
      toolJournal: 'workflowRunStoreToolJournal',
      memoryStore: 'OmegaCrewMemory (FileMemoryStore + win32 EPERM atomic fallback)'
    }
  };
}

export function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

export function readCheckpointProjection(ckptFile) {
  if (!fs.existsSync(ckptFile)) {
    return { exists: false, corrupt: false, data: null };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(ckptFile, 'utf8'));
    if (!parsed || typeof parsed !== 'object') {
      return { exists: true, corrupt: true, data: null };
    }
    return { exists: true, corrupt: false, data: parsed };
  } catch {
    return { exists: true, corrupt: true, data: null };
  }
}

export function extractCompletedCyclesFromDurableRun(omegaRun) {
  const cps = Array.isArray(omegaRun?.checkpoints) ? omegaRun.checkpoints : [];
  const cycles = cps
    .map((c) => Number(c?.cycle))
    .filter((n) => Number.isInteger(n) && n > 0);
  return [...new Set(cycles)].sort((a, b) => a - b);
}

export function isDurableRunCompleted(omegaRun) {
  if (!omegaRun) return false;
  if (omegaRun.status === 'completed') return true;
  const cps = Array.isArray(omegaRun.checkpoints) ? omegaRun.checkpoints : [];
  return cps.some((c) => c?.cycle === 'SHIFT_COMPLETE' || c?.status === 'COMPLETED');
}

export function extractToolJournalTotal(omegaRun, fallbackCount) {
  const cps = Array.isArray(omegaRun?.checkpoints) ? omegaRun.checkpoints : [];
  for (let i = cps.length - 1; i >= 0; i -= 1) {
    const val = Number(cps[i]?.toolJournalEntries);
    if (Number.isFinite(val) && val >= 0) return val;
  }
  return Number.isFinite(Number(fallbackCount)) ? Number(fallbackCount) : 0;
}

export async function findAuthoritativeIncompleteRun(durableStore, { totalCycles, preferredRunId }) {
  if (preferredRunId) {
    const preferred = await durableStore.get(preferredRunId);
    if (preferred && !isDurableRunCompleted(preferred) && Number(preferred.metadata?.totalCycles) === totalCycles) {
      return preferred;
    }
  }
  const allRuns = await durableStore.list();
  const candidates = allRuns.filter((r) => (
    r?.agent === 'nightwatch-autonomous'
    && !isDurableRunCompleted(r)
    && Number(r?.metadata?.totalCycles) === totalCycles
  ));
  return candidates.at(-1) || null;
}

function sameCycleList(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((v, idx) => v === b[idx]);
}

function buildResumedState(authoritativeRun, proj, totalCycles, targetRepo) {
  const completedCycles = extractCompletedCyclesFromDurableRun(authoritativeRun);
  const prevProjectionCycles = Array.isArray(proj.data?.completedCycles) ? proj.data.completedCycles : [];
  const sameRun = proj.data?.omegaDurableRunId === authoritativeRun.id;
  const splitBrainReconciled = proj.corrupt || !proj.exists || !sameRun || !sameCycleList(completedCycles, prevProjectionCycles);
  const priorRestarts = sameRun && Number.isInteger(proj.data?.restarts) ? proj.data.restarts : 0;
  const priorJournal = sameRun ? proj.data?.toolJournalEntries : 0;
  const priorEvents = sameRun && Array.isArray(proj.data?.resumeEvents) ? proj.data.resumeEvents : [];
  const resumedAt = new Date().toISOString();
  const nextEvent = {
    resumedAt,
    fromCycle: completedCycles.length,
    omegaDurableRunId: authoritativeRun.id,
    splitBrainReconciled,
    ckptCorrupt: proj.corrupt
  };

  const state = {
    shiftId: authoritativeRun.input?.sessionId || proj.data?.shiftId || ('shift-' + Date.now()),
    omegaDurableRunId: authoritativeRun.id,
    workflowId: authoritativeRun.metadata?.workflowId || 'nightwatch-6h-autonomous-shift',
    targetRepo: authoritativeRun.metadata?.targetRepo || targetRepo,
    status: 'RUNNING',
    startedAt: authoritativeRun.createdAt || proj.data?.startedAt || resumedAt,
    lastResumedAt: resumedAt,
    totalCycles,
    completedCycles,
    toolJournalEntries: extractToolJournalTotal(authoritativeRun, priorJournal),
    restarts: priorRestarts + 1,
    resumedFromCycle: completedCycles.length,
    resumeEvents: [...priorEvents.slice(-19), nextEvent],
    authority: STATE_AUTHORITY_CONTRACT.schemaVersion
  };
  return { state, splitBrainReconciled };
}

export async function reconcileShiftState({
  durableStore,
  ckptFile,
  totalCycles,
  targetRepo,
  fresh = false,
  explicitResume = false
}) {
  const proj = readCheckpointProjection(ckptFile);
  const preferredRunId = !fresh && proj.data?.omegaDurableRunId ? proj.data.omegaDurableRunId : null;
  const authoritativeRun = fresh
    ? null
    : await findAuthoritativeIncompleteRun(durableStore, { totalCycles, preferredRunId });

  if (authoritativeRun) {
    const { state, splitBrainReconciled } = buildResumedState(authoritativeRun, proj, totalCycles, targetRepo);
    writeJsonAtomic(ckptFile, state);
    return {
      mode: 'resumed',
      state,
      authoritativeSource: 'FileDurableRunStore',
      ckptCorrupt: proj.corrupt,
      splitBrainReconciled
    };
  }

  if (explicitResume) {
    throw new Error('NO_INCOMPLETE_SHIFT_TO_RESUME:No incomplete nightwatch-autonomous run found in FileDurableRunStore for totalCycles=' + totalCycles);
  }

  const shiftId = 'shift-' + Date.now();
  const createdRun = await durableStore.create({
    agent: 'nightwatch-autonomous',
    input: { sessionId: shiftId, targetRepo },
    status: 'running',
    metadata: { workflowId: 'nightwatch-6h-autonomous-shift', totalCycles, targetRepo }
  });

  const state = {
    shiftId,
    omegaDurableRunId: createdRun.id,
    workflowId: 'nightwatch-6h-autonomous-shift',
    targetRepo,
    status: 'RUNNING',
    startedAt: new Date().toISOString(),
    totalCycles,
    completedCycles: [],
    toolJournalEntries: 0,
    restarts: 0,
    resumedFromCycle: 0,
    resumeEvents: [],
    authority: STATE_AUTHORITY_CONTRACT.schemaVersion
  };

  writeJsonAtomic(ckptFile, state);
  return {
    mode: 'fresh',
    state,
    authoritativeSource: 'FileDurableRunStore',
    ckptCorrupt: proj.corrupt,
    splitBrainReconciled: false
  };
}

export function appendTelemetryIdempotent(telemetryFile, record) {
  if (fs.existsSync(telemetryFile)) {
    const lines = fs.readFileSync(telemetryFile, 'utf8').split('\n').filter(Boolean);
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (Number(parsed?.cycle) === Number(record.cycle)) {
          return false;
        }
      } catch {
        // Ignore truncated trailing telemetry line from prior hard kill.
      }
    }
  }
  fs.appendFileSync(telemetryFile, JSON.stringify(record) + '\n', 'utf8');
  return true;
}
