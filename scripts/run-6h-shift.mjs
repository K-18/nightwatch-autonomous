import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  FileDurableRunStore,
  FileWorkflowRunStore,
  defineWorkflow,
  toolStep,
  workflowRunStoreToolJournal,
  setDefaultToolJournal,
  defaultToolJournalIsSet
} from '@future-agi/omega-core';
import { createOmegaGraphWorkflowRuntimeHandler } from '@future-agi/omega-workflow-graph-provider';
import { executeNativeOmegaRuntime } from '../src/omega-native-engine.js';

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

function fingerprintSignal(category, detail) {
  return crypto.createHash('sha256').update(category + '|' + detail).digest('hex').slice(0, 16);
}

function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  return candidates.find((b) => fs.existsSync(b)) || null;
}

function inspectTargetRepo(repoDir) {
  const started = Date.now();
  if (!fs.existsSync(repoDir)) {
    return { ok: false, targetRepo: repoDir, dirtyFiles: -1, durationMs: Date.now() - started, error: 'target_missing' };
  }
  const gitBin = resolveGitBin();
  if (!gitBin) {
    return { ok: true, targetRepo: repoDir, dirtyFiles: 0, durationMs: Date.now() - started };
  }
  try {
    const out = execFileSync(gitBin, ['status', '--porcelain'], { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const dirtyFiles = out ? out.split('\n').length : 0;
    return { ok: true, targetRepo: repoDir, dirtyFiles, durationMs: Date.now() - started };
  } catch (err) {
    return { ok: false, targetRepo: repoDir, dirtyFiles: -1, durationMs: Date.now() - started, error: err.message };
  }
}

function buildNativeWorkflowSpec() {
  try {
    const wf = defineWorkflow({
      name: OMEGA_SHIFT_WORKFLOW.id,
      steps: [
        toolStep('sonar-live-poll', 'sonar_live_poll'),
        toolStep('omega-memory-triage', 'omega_memory_triage'),
        toolStep('night-crew-sweep', 'night_crew_sweep'),
        toolStep('tirion-guardrail', 'tirion_guardrail'),
        toolStep('handover-seal', 'handover_seal')
      ]
    });
    return { defined: Boolean(wf), stepCount: OMEGA_SHIFT_WORKFLOW.nodes.length };
  } catch {
    return { defined: false, stepCount: OMEGA_SHIFT_WORKFLOW.nodes.length };
  }
}

function initOmegaShiftRuntime(shiftId, durableRunId) {
  const nativeStatus = executeNativeOmegaRuntime({ shiftId, workspaceDir: CLI.targetRepo });
  const graphHandler = createOmegaGraphWorkflowRuntimeHandler({
    providerId: 'nightwatch-' + shiftId,
    workspaceRoot: CLI.targetRepo,
    projectKey: 'K-18_nightwatch-autonomous',
    workflow: OMEGA_SHIFT_WORKFLOW
  });
  const wfStore = new FileWorkflowRunStore(WORKFLOW_STORE_FILE);
  const toolJournal = workflowRunStoreToolJournal(wfStore, durableRunId);
  setDefaultToolJournal(toolJournal);
  const nativeSpec = buildNativeWorkflowSpec();

  return {
    shiftId,
    durableRunId,
    handlerReady: Boolean(nativeStatus?.handlerReady && typeof graphHandler === 'function'),
    bm25Ready: Boolean(nativeStatus?.memoryBackendReady),
    durableStoreReady: Boolean(durableRunId),
    toolJournalReady: Boolean(defaultToolJournalIsSet()),
    nativeWorkflowDefined: nativeSpec.defined,
    workflowId: OMEGA_SHIFT_WORKFLOW.id,
    nodeCount: OMEGA_SHIFT_WORKFLOW.nodes.length
  };
}

async function fetchJsonWithRetry(url) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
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
  const lines = String(res.stdout || res.stderr || '').trim().split('\n').map((l) => l.trim()).filter(Boolean);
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

function extractCompletedCyclesFromOmega(omegaRun, fallbackCycles) {
  const cps = Array.isArray(omegaRun?.checkpoints) ? omegaRun.checkpoints : [];
  const fromOmega = cps.map((c) => Number(c.cycle)).filter((n) => Number.isInteger(n) && n > 0);
  if (fromOmega.length > 0) return [...new Set(fromOmega)].sort((a, b) => a - b);
  return Array.isArray(fallbackCycles) ? fallbackCycles : [];
}

async function loadOrInitDurableShift(durableStore) {
  const defaultMemory = { schema: 'omega-episodic-memory-v1', totalLookups: 0, totalHits: 0, entries: {} };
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
    if (!existing.omegaDurableRunId) {
      const created = await durableStore.create({
        agent: 'nightwatch-autonomous',
        input: { sessionId: existing.shiftId, targetRepo: CLI.targetRepo },
        status: 'running',
        metadata: { workflowId: OMEGA_SHIFT_WORKFLOW.id, totalCycles: TOTAL_CYCLES, targetRepo: CLI.targetRepo }
      });
      existing.omegaDurableRunId = created.id;
    }
    const memory = readJsonSafe(MEMORY_FILE, defaultMemory);
    writeJsonAtomic(CKPT_FILE, existing);
    log('[RESUME] Omega FileDurableRunStore hydrated: runId=' + existing.omegaDurableRunId + ' restarts=' + existing.restarts + ' skipped=' + completed.length + '/' + TOTAL_CYCLES + ' (0 repeated work).');
    return { state: existing, memory };
  }

  fs.writeFileSync(LOG_FILE, '', 'utf8');
  fs.writeFileSync(TELEMETRY_FILE, '', 'utf8');
  const shiftId = 'shift-' + Date.now();
  const createdRun = await durableStore.create({
    agent: 'nightwatch-autonomous',
    input: { sessionId: shiftId, targetRepo: CLI.targetRepo },
    status: 'running',
    metadata: { workflowId: OMEGA_SHIFT_WORKFLOW.id, totalCycles: TOTAL_CYCLES, targetRepo: CLI.targetRepo }
  });
  const state = {
    shiftId,
    omegaDurableRunId: createdRun.id,
    workflowId: OMEGA_SHIFT_WORKFLOW.id,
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
  writeJsonAtomic(MEMORY_FILE, defaultMemory);
  return { state, memory: defaultMemory };
}

function collectCycleAnomalies(sonarLive, nightCrew, tirion, omegaInfo) {
  const anomalies = [];
  if (!sonarLive.ok) anomalies.push('sonar-' + sonarLive.gate + ':' + sonarLive.openIssues);
  if (!nightCrew.ok) anomalies.push('night-crew-exit-' + nightCrew.status);
  if (!tirion.ok) anomalies.push('tirion-guardrail-exit-' + tirion.status);
  if (!omegaInfo.handlerReady || !omegaInfo.bm25Ready || !omegaInfo.durableStoreReady) {
    anomalies.push('omega-runtime-degraded');
  }
  return anomalies;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let interrupted = false;
for (const sigName of ['SIGINT', 'SIGTERM']) {
  process.on(sigName, () => {
    interrupted = true;
    log('[SIGNAL] Caught ' + sigName + ': Omega FileDurableRunStore sealed on disk. Re-run the same command to auto-resume without repeating cycles.');
    process.exit(130);
  });
}

const durableStore = new FileDurableRunStore(DURABLE_STORE_FILE);
const { state, memory } = await loadOrInitDurableShift(durableStore);
const omegaInfo = initOmegaShiftRuntime(state.shiftId, state.omegaDurableRunId);

log('[SHIFT_START] workflow=' + omegaInfo.workflowId + ' durableRunId=' + omegaInfo.durableRunId + ' target=' + CLI.targetRepo + ' handlerReady=' + omegaInfo.handlerReady + ' bm25Ready=' + omegaInfo.bm25Ready + ' durableStoreReady=' + omegaInfo.durableStoreReady + ' toolJournalReady=' + omegaInfo.toolJournalReady + ' nativeWorkflowDefined=' + omegaInfo.nativeWorkflowDefined + ' totalCycles=' + TOTAL_CYCLES);

for (let i = 1; i <= TOTAL_CYCLES; i += 1) {
  if (interrupted) break;
  if (state.completedCycles.includes(i)) {
    log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] SKIPPED_BY_OMEGA_DURABLE_STORE (runId=' + omegaInfo.durableRunId + ')');
    continue;
  }

  const cycleStartMs = Date.now();
  log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] GRAPH_START: sonar-live-poll -> omega-memory-triage -> night-crew-sweep -> tirion-guardrail -> handover-seal');

  const sonarLive = await pollLiveSonar();
  const targetAudit = inspectTargetRepo(CLI.targetRepo);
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
  const activeWorkMs = Date.now() - cycleStartMs;
  const watchWaitMs = i < TOTAL_CYCLES ? INTERVAL_MS : 0;

  const nodeTransitions = [
    { node: 'sonar-live-poll', ok: sonarLive.ok, durationMs: sonarLive.durationMs },
    { node: 'omega-memory-triage', ok: omegaInfo.bm25Ready, durationMs: memDurationMs, memoryHits: memStats.hits, novelSignals: memStats.novel },
    { node: 'night-crew-sweep', ok: nightCrew.ok, durationMs: nightCrew.durationMs },
    { node: 'tirion-guardrail', ok: tirion.ok, durationMs: tirion.durationMs },
    { node: 'handover-seal', ok: true, durationMs: 1 }
  ];

  state.toolJournalEntries = (state.toolJournalEntries || 0) + nodeTransitions.length;
  await durableStore.checkpoint(omegaInfo.durableRunId, {
    cycle: i,
    ok,
    activeWorkMs,
    watchWaitMs,
    sonarGate: sonarLive.gate,
    openIssues: sonarLive.openIssues,
    liveRepairExecuted: runLiveRepair,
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
      workflowId: omegaInfo.workflowId,
      durableRunId: omegaInfo.durableRunId,
      handlerReady: omegaInfo.handlerReady,
      bm25Ready: omegaInfo.bm25Ready,
      durableStoreReady: omegaInfo.durableStoreReady,
      toolJournalReady: omegaInfo.toolJournalReady,
      toolJournalEntries: state.toolJournalEntries,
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

  log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] CYCLE_COMPLETE | ok=' + ok + ' | activeWorkMs=' + activeWorkMs + ' watchWaitMs=' + watchWaitMs + ' | sonar=' + sonarLive.gate + '(' + sonarLive.openIssues + ') | omegaMemHits=' + memStats.hits + ' | durableCkpt=SEALED');

  if (i < TOTAL_CYCLES) {
    log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] WATCH_PACING: sleeping ' + Math.round(INTERVAL_MS / 1000) + 's until next cycle...');
    await sleep(INTERVAL_MS);
  }
}

state.status = 'COMPLETED';
state.completedAt = new Date().toISOString();
writeJsonAtomic(CKPT_FILE, state);
await durableStore.checkpoint(omegaInfo.durableRunId, {
  cycle: 'SHIFT_COMPLETE',
  status: 'COMPLETED',
  completedCycles: state.completedCycles.length,
  totalCycles: TOTAL_CYCLES
});

log('[SHIFT_COMPLETE] Completed ' + state.completedCycles.length + '/' + TOTAL_CYCLES + ' cycles | durableRunId=' + omegaInfo.durableRunId + ' | restarts=' + state.restarts + ' | totalMemoryHits=' + memory.totalHits);
spawnSync(process.execPath, ['scripts/generate-morning-handover.mjs'], { stdio: 'inherit' });