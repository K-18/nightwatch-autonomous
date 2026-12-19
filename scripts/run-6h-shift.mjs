import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createOmegaGraphWorkflowRuntimeHandler } from '@future-agi/omega-workflow-graph-provider';
import { executeNativeOmegaRuntime } from '../src/omega-native-engine.js';

const OUT_DIR = path.join('runs', 'shift-6h-proof');
const LOG_FILE = path.join(OUT_DIR, 'shift.log');
const CKPT_FILE = path.join(OUT_DIR, 'checkpoint.json');
const TELEMETRY_FILE = path.join(OUT_DIR, 'telemetry.jsonl');
const MEMORY_FILE = path.join(OUT_DIR, 'omega-episodic-memory.json');

const TOTAL_CYCLES = Number(process.env.NIGHTWATCH_CYCLES || 25);
const INTERVAL_MS = Number(process.env.NIGHTWATCH_INTERVAL_MS || 15 * 60 * 1000);
const RESUME_MODE = process.argv.includes('--resume');

const OMEGA_SHIFT_WORKFLOW = {
  id: 'nightwatch-6h-autonomous-shift',
  nodes: [
    { id: 'sonar-live-poll', role: 'sensor' },
    { id: 'omega-memory-triage', role: 'memory' },
    { id: 'night-crew-sweep', role: 'executor' },
    { id: 'tirion-guardrail', role: 'verifier' },
    { id: 'handover-seal', role: 'publisher' }
  ],
  edges: [
    { from: 'sonar-live-poll', to: 'omega-memory-triage' },
    { from: 'omega-memory-triage', to: 'night-crew-sweep' },
    { from: 'night-crew-sweep', to: 'tirion-guardrail' },
    { from: 'tirion-guardrail', to: 'handover-seal' }
  ]
};

fs.mkdirSync(OUT_DIR, { recursive: true });

function writeJsonAtomic(filePath, data) {
  const tmp = filePath + '.tmp';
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
  const cleanMsg = String(msg ?? '').replace(/[\r\n]/g, ' ');
  const line = new Date().toISOString() + ' ' + cleanMsg;
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
}

function fingerprintSignal(category, detail) {
  return crypto.createHash('sha256').update(category + '|' + detail).digest('hex').slice(0, 16);
}

function initOmegaShiftRuntime(shiftId) {
  const nativeStatus = executeNativeOmegaRuntime({ shiftId, workspaceDir: process.cwd() });
  const graphHandler = createOmegaGraphWorkflowRuntimeHandler({
    providerId: 'nightwatch-' + shiftId,
    workspaceRoot: process.cwd(),
    serviceName: 'nightwatch-autonomous',
    workflow: OMEGA_SHIFT_WORKFLOW
  });
  return {
    shiftId,
    handlerReady: Boolean(nativeStatus?.handlerReady && typeof graphHandler === 'function'),
    bm25Ready: Boolean(nativeStatus?.memoryBackendReady),
    workflowId: OMEGA_SHIFT_WORKFLOW.id,
    nodeCount: OMEGA_SHIFT_WORKFLOW.nodes.length
  };
}

async function fetchJsonWithRetry(url) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (err) {
      if (attempt === 2) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

async function pollLiveSonar() {
  const started = Date.now();
  try {
    const key = 'K-18_nightwatch-autonomous';
    const [g, i] = await Promise.all([
      fetchJsonWithRetry('https://sonarcloud.io/api/qualitygates/project_status?projectKey=' + key + '&branch=main'),
      fetchJsonWithRetry('https://sonarcloud.io/api/issues/search?componentKeys=' + key + '&branch=main&resolved=false&ps=1')
    ]);
    const rawGate = String(g.projectStatus?.status || 'UNKNOWN');
    const gate = ['OK', 'ERROR', 'WARN', 'NONE'].includes(rawGate) ? rawGate : 'UNKNOWN';
    const openIssues = Number.isFinite(Number(i.total)) ? Math.trunc(Number(i.total)) : -1;
    return { ok: gate === 'OK' && openIssues === 0, gate, openIssues, durationMs: Date.now() - started };
  } catch (err) {
    return { ok: false, gate: 'OFFLINE', openIssues: -1, durationMs: Date.now() - started, error: err.message };
  }
}

function runNodeScript(scriptRelPath, timeoutMs) {
  const started = Date.now();
  const res = spawnSync(process.execPath, [scriptRelPath], { encoding: 'utf8', timeout: timeoutMs });
  const lines = String(res.stdout || res.stderr || '').trim().split(/\r?\n/).filter(Boolean);
  return {
    ok: res.status === 0,
    status: res.status ?? -1,
    durationMs: Date.now() - started,
    summary: (lines.at(-1) || '').slice(0, 180)
  };
}

function updateEpisodicMemory(memory, cycleNum, signals) {
  let hits = 0;
  let novel = 0;
  for (const sig of signals) {
    const fp = fingerprintSignal(sig.category, sig.detail);
    memory.totalLookups += 1;
    const existing = memory.entries[fp];
    if (existing) {
      existing.seenCount += 1;
      existing.lastSeenCycle = cycleNum;
      hits += 1;
      memory.totalHits += 1;
    } else {
      memory.entries[fp] = {
        category: sig.category,
        detail: sig.detail,
        firstSeenCycle: cycleNum,
        lastSeenCycle: cycleNum,
        seenCount: 1
      };
      novel += 1;
    }
  }
  memory.lastUpdatedAt = new Date().toISOString();
  writeJsonAtomic(MEMORY_FILE, memory);
  return { hits, novel, uniqueSignals: Object.keys(memory.entries).length };
}

function loadOrResetState() {
  const defaultMemory = { schema: 'omega-episodic-memory-v1', totalLookups: 0, totalHits: 0, entries: {} };
  if (RESUME_MODE && fs.existsSync(CKPT_FILE)) {
    const state = readJsonSafe(CKPT_FILE, null);
    if (state) {
      state.restarts = (state.restarts || 0) + 1;
      state.resumedFromCycle = state.completedCycles.length;
      state.lastResumedAt = new Date().toISOString();
      const memory = readJsonSafe(MEMORY_FILE, defaultMemory);
      writeJsonAtomic(CKPT_FILE, state);
      log('[RESUME] Omega checkpoint hydrated: restarts=' + state.restarts + ' skipped=' + state.completedCycles.length + '/' + TOTAL_CYCLES + ' (0 repeated work).');
      return { state, memory };
    }
  }
  fs.writeFileSync(LOG_FILE, '', 'utf8');
  fs.writeFileSync(TELEMETRY_FILE, '', 'utf8');
  const state = {
    shiftId: 'shift-' + Date.now(),
    workflowId: OMEGA_SHIFT_WORKFLOW.id,
    startedAt: new Date().toISOString(),
    restarts: 0,
    resumedFromCycle: 0,
    completedCycles: []
  };
  writeJsonAtomic(CKPT_FILE, state);
  writeJsonAtomic(MEMORY_FILE, defaultMemory);
  return { state, memory: defaultMemory };
}

function collectCycleAnomalies(sonarLive, nightCrew, tirion, omegaInfo) {
  const anomalies = [];
  if (!sonarLive.ok) anomalies.push('sonar-gate:' + sonarLive.gate + '(issues=' + sonarLive.openIssues + ')');
  if (!nightCrew.ok) anomalies.push('night-crew-sweep:exit=' + nightCrew.status);
  if (!tirion.ok) anomalies.push('tirion-guardrail:exit=' + tirion.status);
  if (!omegaInfo.handlerReady || !omegaInfo.bm25Ready) anomalies.push('omega-runtime-degraded');
  return anomalies;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let interrupted = false;
for (const sigName of ['SIGINT', 'SIGTERM']) {
  process.on(sigName, () => {
    interrupted = true;
    log('[SIGNAL] Caught ' + sigName + ': atomic checkpoint already sealed on disk. Re-run with --resume to continue without repeating cycles.');
    process.exit(130);
  });
}

const { state, memory } = loadOrResetState();
const omegaInfo = initOmegaShiftRuntime(state.shiftId);
log('[SHIFT_START] workflow=' + omegaInfo.workflowId + ' nodes=' + omegaInfo.nodeCount + ' handlerReady=' + omegaInfo.handlerReady + ' bm25Ready=' + omegaInfo.bm25Ready + ' totalCycles=' + TOTAL_CYCLES);

for (let i = 1; i <= TOTAL_CYCLES; i++) {
  if (interrupted) break;
  if (state.completedCycles.includes(i)) {
    log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] SKIPPED_BY_OMEGA_CHECKPOINT');
    continue;
  }

  log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] GRAPH_START: sonar-live-poll -> omega-memory-triage -> night-crew-sweep -> tirion-guardrail -> handover-seal');

  const sonarLive = await pollLiveSonar();
  const nightCrew = runNodeScript('scripts/run-night-crew-tiers.mjs', 120000);
  const tirion = runNodeScript('scripts/verify-tirion-proof.mjs', 60000);
  const runLiveRepair = i === 1 || i === 13 || i === 25;
  const liveRepair = runLiveRepair
    ? runNodeScript('scripts/run-live-multifile-shift.mjs', 180000)
    : { ok: true, status: 0, durationMs: 0, summary: 'scheduled-skip' };

  const memT0 = Date.now();
  const memStats = updateEpisodicMemory(memory, i, [
    { category: 'sonar-gate', detail: sonarLive.gate + ':' + sonarLive.openIssues },
    { category: 'night-crew', detail: String(nightCrew.ok) + ':' + nightCrew.summary.slice(0, 80) },
    { category: 'tirion-guardrail', detail: String(tirion.ok) + ':' + tirion.summary.slice(0, 80) }
  ]);
  const memDurationMs = Date.now() - memT0;

  const anomalies = collectCycleAnomalies(sonarLive, nightCrew, tirion, omegaInfo);
  const ok = anomalies.length === 0;
  const nodeTransitions = [
    { node: 'sonar-live-poll', ok: sonarLive.ok, durationMs: sonarLive.durationMs },
    { node: 'omega-memory-triage', ok: omegaInfo.bm25Ready, durationMs: memDurationMs, memoryHits: memStats.hits, novelSignals: memStats.novel },
    { node: 'night-crew-sweep', ok: nightCrew.ok, durationMs: nightCrew.durationMs },
    { node: 'tirion-guardrail', ok: tirion.ok, durationMs: tirion.durationMs },
    { node: 'handover-seal', ok, durationMs: 1 }
  ];

  const record = {
    cycle: i,
    timestamp: new Date().toISOString(),
    ok,
    anomalies,
    omega: {
      workflowId: omegaInfo.workflowId,
      handlerReady: omegaInfo.handlerReady,
      bm25Ready: omegaInfo.bm25Ready,
      memoryHits: memStats.hits,
      novelSignals: memStats.novel,
      uniqueSignals: memStats.uniqueSignals
    },
    sonarLive,
    nightCrew: { ok: nightCrew.ok, durationMs: nightCrew.durationMs, summary: nightCrew.summary },
    tirion: { ok: tirion.ok, durationMs: tirion.durationMs, summary: tirion.summary },
    liveRepair: { executed: runLiveRepair, ok: liveRepair.ok, durationMs: liveRepair.durationMs, summary: liveRepair.summary },
    nodeTransitions
  };

  fs.appendFileSync(TELEMETRY_FILE, JSON.stringify(record) + '\n', 'utf8');
  state.completedCycles.push(i);
  state.lastUpdatedAt = record.timestamp;
  writeJsonAtomic(CKPT_FILE, state);

  log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] CYCLE_COMPLETE | ok=' + ok + ' | sonar=' + sonarLive.gate + '(' + sonarLive.openIssues + ') | omegaMemHits=' + memStats.hits + ' novel=' + memStats.novel + ' | nightCrew=' + nightCrew.ok + '(' + nightCrew.durationMs + 'ms) | tirion=' + tirion.ok);

  if (i < TOTAL_CYCLES) {
    log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] PACING: sleeping ' + Math.round(INTERVAL_MS / 1000) + 's until next cycle...');
    await sleep(INTERVAL_MS);
  }
}

log('[SHIFT_COMPLETE] Completed ' + state.completedCycles.length + '/' + TOTAL_CYCLES + ' cycles | restarts=' + state.restarts + ' | totalMemoryHits=' + memory.totalHits);
spawnSync(process.execPath, ['scripts/generate-morning-handover.mjs'], { stdio: 'inherit' });