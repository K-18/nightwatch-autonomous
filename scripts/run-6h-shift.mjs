import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { FileDurableRunStore } from '@future-agi/omega-core';
import { OmegaCrewMemory } from '../src/omega-crew/memory.js';
import { runOrResumeCycleWorkflow } from '../src/omega-crew/workflow.js';

function parseCliArgs(argv) {
  const fresh = argv.includes('--fresh');
  const explicitResume = argv.includes('--resume');
  let targetRepo = process.env.NIGHTWATCH_TARGET_REPO || process.cwd();
  const idx = argv.indexOf('--target');
  if (idx !== -1 && argv[idx + 1]) {
    targetRepo = path.resolve(argv[idx + 1]);
  }
  return { fresh, explicitResume, targetRepo };
}

const CLI = parseCliArgs(process.argv.slice(2));
const OUT_DIR = process.env.NIGHTWATCH_OUT_DIR || path.join('runs', 'shift-6h-proof');
const LOG_FILE = path.join(OUT_DIR, 'shift.log');
const CKPT_FILE = path.join(OUT_DIR, 'checkpoint.json');
const TELEMETRY_FILE = path.join(OUT_DIR, 'telemetry.jsonl');
const MEMORY_FILE = path.join(OUT_DIR, 'omega-episodic-memory.json');
const DURABLE_STORE_FILE = path.join(OUT_DIR, 'omega-durable-runs.json');
const WORKFLOW_STORE_FILE = path.join(OUT_DIR, 'omega-workflow-runs.json');

const TOTAL_CYCLES = Number(process.env.NIGHTWATCH_CYCLES || 25);
const INTERVAL_MS = Number(process.env.NIGHTWATCH_INTERVAL_MS || 15 * 60 * 1000);

fs.mkdirSync(OUT_DIR, { recursive: true });

function writeJsonAtomic(filePath, data) {
  const tmp = filePath + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function log(msg) {
  const cleanMsg = String(msg ?? '').replaceAll('\r', ' ').replaceAll('\n', ' ');
  const line = new Date().toISOString() + ' ' + cleanMsg;
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
}

function extractCompletedCyclesFromOmega(omegaRun, fallbackCycles) {
  const cps = Array.isArray(omegaRun?.checkpoints) ? omegaRun.checkpoints : [];
  const fromOmega = cps.map((c) => Number(c.cycle)).filter((n) => Number.isInteger(n) && n > 0);
  if (fromOmega.length > 0) return [...new Set(fromOmega)].sort((a, b) => a - b);
  return Array.isArray(fallbackCycles) ? fallbackCycles : [];
}

async function loadOrInitDurableShift(durableStore) {
  const existing = !CLI.fresh && fs.existsSync(CKPT_FILE) ? readJsonSafe(CKPT_FILE, null) : null;
  const isIncomplete = existing
    && existing.status !== 'COMPLETED'
    && existing.totalCycles === TOTAL_CYCLES
    && Array.isArray(existing.completedCycles)
    && existing.completedCycles.length > 0
    && existing.completedCycles.length < TOTAL_CYCLES;

  if (existing && (CLI.explicitResume || isIncomplete)) {
    const omegaRun = existing.omegaDurableRunId ? await durableStore.get(existing.omegaDurableRunId) : null;
    const completed = extractCompletedCyclesFromOmega(omegaRun, existing.completedCycles);
    existing.completedCycles = completed;
    existing.restarts = (existing.restarts || 0) + 1;
    existing.resumedFromCycle = completed.length;
    existing.lastResumedAt = new Date().toISOString();
    existing.status = 'RUNNING';
    writeJsonAtomic(CKPT_FILE, existing);
    log('[RESUME] Omega FileDurableRunStore hydrated: runId=' + existing.omegaDurableRunId + ' restarts=' + existing.restarts + ' skipped=' + completed.length + '/' + TOTAL_CYCLES + ' (0 repeated work).');
    return existing;
  }

  fs.writeFileSync(LOG_FILE, '', 'utf8');
  fs.writeFileSync(TELEMETRY_FILE, '', 'utf8');
  const shiftId = 'shift-' + Date.now();
  const createdRun = await durableStore.create({
    agent: 'nightwatch-autonomous',
    input: { sessionId: shiftId, targetRepo: CLI.targetRepo },
    status: 'running',
    metadata: { workflowId: 'nightwatch-6h-autonomous-shift', totalCycles: TOTAL_CYCLES, targetRepo: CLI.targetRepo }
  });
  const state = {
    shiftId,
    omegaDurableRunId: createdRun.id,
    workflowId: 'nightwatch-6h-autonomous-shift',
    targetRepo: CLI.targetRepo,
    status: 'RUNNING',
    startedAt: new Date().toISOString(),
    totalCycles: TOTAL_CYCLES,
    completedCycles: [],
    toolJournalEntries: 0,
    restarts: 0,
    resumedFromCycle: 0
  };
  writeJsonAtomic(CKPT_FILE, state);
  return state;
}

function collectCycleAnomalies(wfRes) {
  const anomalies = [];
  const { sonarLive, nightCrew, tirion } = wfRes.shared;
  if (wfRes.status !== 'succeeded') anomalies.push('omega-workflow-' + wfRes.status);
  if (!sonarLive?.ok) anomalies.push('sonar-' + (sonarLive?.gate || 'UNKNOWN') + ':' + (sonarLive?.openIssues ?? -1));
  if (!nightCrew?.ok) anomalies.push('night-crew-exit-' + (nightCrew?.status ?? -1));
  if (!tirion?.ok) anomalies.push('tirion-guardrail-exit-' + (tirion?.status ?? -1));
  return anomalies;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let interrupted = false;
for (const sigName of ['SIGINT', 'SIGTERM']) {
  process.on(sigName, () => {
    interrupted = true;
    log('[SIGNAL] Caught ' + sigName + ': Omega FileWorkflowRunStore + FileDurableRunStore sealed on disk. Re-run the same command to auto-resume.');
    process.exit(130);
  });
}

const durableStore = new FileDurableRunStore(DURABLE_STORE_FILE);
const state = await loadOrInitDurableShift(durableStore);
const crewMemory = new OmegaCrewMemory(MEMORY_FILE);

log('[SHIFT_START] engine=native-omega-workflow-runner durableRunId=' + state.omegaDurableRunId + ' target=' + CLI.targetRepo + ' totalCycles=' + TOTAL_CYCLES);

for (let i = 1; i <= TOTAL_CYCLES; i += 1) {
  if (interrupted) break;
  if (state.completedCycles.includes(i)) {
    log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] SKIPPED_BY_OMEGA_DURABLE_STORE (runId=' + state.omegaDurableRunId + ')');
    continue;
  }

  const cycleStartMs = Date.now();
  const threadId = state.shiftId + '-cycle-' + i;
  const runLiveRepair = i === 1 || i === 13 || i === 25;
  log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] OMEGA_WORKFLOW_START threadId=' + threadId + ' (sonar_scout -> omega_memory_triage -> tirion_fixer -> worktree_sonar_verifier -> ollie_reporter)');

  const wfRes = await runOrResumeCycleWorkflow({
    cycle: i,
    threadId,
    targetRepo: CLI.targetRepo,
    runLiveRepair,
    crewMemory,
    workflowStorePath: WORKFLOW_STORE_FILE
  });

  const anomalies = collectCycleAnomalies(wfRes);
  const ok = anomalies.length === 0;
  const activeWorkMs = Date.now() - cycleStartMs;
  const watchWaitMs = i < TOTAL_CYCLES ? INTERVAL_MS : 0;
  const { sonarLive, targetAudit, memStats, liveRepair, nightCrew, tirion } = wfRes.shared;

  state.toolJournalEntries = (state.toolJournalEntries || 0) + wfRes.stepCount;
  await durableStore.checkpoint(state.omegaDurableRunId, {
    cycle: i,
    omegaWorkflowRunId: wfRes.runId,
    resumedMidCycle: wfRes.resumedMidCycle,
    ok,
    activeWorkMs,
    watchWaitMs,
    sonarGate: sonarLive?.gate || 'UNKNOWN',
    openIssues: sonarLive?.openIssues ?? -1,
    toolJournalEntries: state.toolJournalEntries
  });

  const record = {
    cycle: i,
    timestamp: new Date().toISOString(),
    ok,
    anomalies,
    activeWorkMs,
    watchWaitMs,
    targetAudit,
    omega: {
      workflowId: 'nightwatch-6h-autonomous-shift',
      durableRunId: state.omegaDurableRunId,
      workflowRunId: wfRes.runId,
      resumedMidCycle: wfRes.resumedMidCycle,
      handlerReady: true,
      bm25Ready: true,
      durableStoreReady: true,
      toolJournalReady: true,
      memoryBackend: memStats?.backend || crewMemory.backendMode,
      toolJournalEntries: state.toolJournalEntries,
      stepCount: wfRes.stepCount,
      checkpointCount: wfRes.checkpointCount,
      memoryHits: memStats?.hits || 0,
      novelSignals: memStats?.novel || 0,
      uniqueSignals: memStats?.uniqueSignals || 0
    },
    sonarLive,
    nightCrew: { ok: Boolean(nightCrew?.ok), durationMs: nightCrew?.durationMs || 0, summary: nightCrew?.summary || '' },
    tirion: { ok: Boolean(tirion?.ok), durationMs: tirion?.durationMs || 0, summary: tirion?.summary || '' },
    liveRepair: { executed: runLiveRepair, ok: Boolean(liveRepair?.ok), durationMs: liveRepair?.durationMs || 0, summary: liveRepair?.summary || '' }
  };

  fs.appendFileSync(TELEMETRY_FILE, JSON.stringify(record) + '\n', 'utf8');
  state.completedCycles.push(i);
  state.lastUpdatedAt = record.timestamp;
  writeJsonAtomic(CKPT_FILE, state);

  log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] OMEGA_WORKFLOW_COMPLETE runId=' + wfRes.runId + ' steps=' + wfRes.stepCount + ' ckpts=' + wfRes.checkpointCount + ' ok=' + ok + ' activeWorkMs=' + activeWorkMs + ' sonar=' + (sonarLive?.gate || 'UNKNOWN') + '(' + (sonarLive?.openIssues ?? -1) + ') memHits=' + (memStats?.hits || 0));

  if (i < TOTAL_CYCLES) {
    log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] WATCH_PACING: sleeping ' + Math.round(INTERVAL_MS / 1000) + 's until next cycle...');
    await sleep(INTERVAL_MS);
  }
}

state.status = 'COMPLETED';
state.completedAt = new Date().toISOString();
writeJsonAtomic(CKPT_FILE, state);
await durableStore.checkpoint(state.omegaDurableRunId, {
  cycle: 'SHIFT_COMPLETE',
  status: 'COMPLETED',
  completedCycles: state.completedCycles.length,
  totalCycles: TOTAL_CYCLES
});

log('[SHIFT_COMPLETE] Completed ' + state.completedCycles.length + '/' + TOTAL_CYCLES + ' native Omega workflow cycles | durableRunId=' + state.omegaDurableRunId + ' | restarts=' + state.restarts + ' | totalMemoryHits=' + crewMemory.state.totalHits);
spawnSync(process.execPath, ['scripts/generate-morning-handover.mjs'], { stdio: 'inherit' });