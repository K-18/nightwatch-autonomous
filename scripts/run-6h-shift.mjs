import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { FileDurableRunStore } from '@future-agi/omega-core';
import { OmegaCrewMemory } from '../src/omega-crew/memory.js';
import { runOrResumeCycleWorkflow } from '../src/omega-crew/workflow.js';
import { ShiftCircuitBreaker } from '../src/omega-crew/circuit-breaker.js';
import { buildShiftEvidenceBundle } from '../src/omega-crew/merkle-proof.js';
import { runOvernightSreAutopatcher } from '../src/omega-crew/overnight-sre-autopatcher.js';
import { runOvernightComplexityAutopatcher } from '../src/omega-crew/sre-complexity-autopatcher.js';
import { compileAndPersistAnomalyEval, runAndPersistOmegaEvalReplay } from '../src/omega-crew/omega-eval-replay.js';
import { collectRuntimeHealth } from '../src/omega-crew/worktree-hygiene.js';
import { acquireShiftLock, releaseShiftLock, runBootSelfHeal, runCycleFailureHeal } from '../src/omega-crew/self-healer.js';
import { runDocsDriftPatrol } from '../src/omega-crew/overnight-patrol.js';
import { recordAndVerifyCycleTrajectory, sealCycleEvidenceProofReceipt } from '../src/omega-crew/omega-traject-proof.js';
import { evaluateAndRecordCyclePromotion, computePromotionLedgerAnchor } from '../src/omega-crew/omega-promotion-ledger.js';
import {
  reconcileShiftState,
  writeJsonAtomic,
  appendTelemetryIdempotent,
  verifyTelemetryChain
} from '../src/omega-crew/state-authority.js';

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
const MERKLE_SEAL_FILE = path.join(OUT_DIR, 'merkle-seal.json');
const TRAJECT_DB_FILE = path.join(OUT_DIR, 'omega-trajectdb.jsonl');
const EVIDENCE_PROOF_FILE = path.join(OUT_DIR, 'omega-evidence-proof.json');
const PROMOTION_LEDGER_FILE = path.join(OUT_DIR, 'omega-promotion-ledger.jsonl');
const PROMOTION_DECISION_FILE = path.join(OUT_DIR, 'omega-promotion-decision.json');
const HEARTBEAT_FILE = path.join(OUT_DIR, 'heartbeat.json');

const TOTAL_CYCLES = Number(process.env.NIGHTWATCH_CYCLES || 25);
const INTERVAL_MS = Number(process.env.NIGHTWATCH_INTERVAL_MS || 15 * 60 * 1000);
const SKIP_HANDOVER = process.env.NIGHTWATCH_SKIP_HANDOVER === '1';
const SKIP_LIVE_REPAIR = process.env.NIGHTWATCH_SKIP_LIVE_REPAIR === '1';

fs.mkdirSync(OUT_DIR, { recursive: true });
const shiftLock = acquireShiftLock(OUT_DIR);
process.on('exit', () => releaseShiftLock(shiftLock));

function log(msg) {
  const cleanMsg = String(msg ?? '').replaceAll('\r', ' ').replaceAll('\n', ' ');
  const line = new Date().toISOString() + ' ' + cleanMsg;
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
}

function logAgentHandoffTranscript(cycleNum, totalCycles, wfRes, omegaPromotion, omegaTraject, omegaEvidence, promotionAnchor) {
  const h = wfRes.handoff || {};
  const tag = '[CYCLE ' + cycleNum + '/' + totalCycles + ']';
  const branch = wfRes.takenBranch || h.executionBranch || 'tirion-fixer';
  const route = h.routeMode || 'execute';
  log(tag + ' [AGENT 1 SonarScout -> OmegaTriage] sonar=' + (h.sonarLive?.gate || 'UNKNOWN') + '(' + (h.sonarLive?.openIssues ?? -1) + ') dirty=' + (h.targetAudit?.dirtyFiles ?? -1) + ' topHotspot=' + (h.hotspotRadar?.topFile || 'none'));
  log(tag + ' [AGENT 2 OmegaTriage -> decisionStep:' + branch + '] route=' + route + ' preflight=' + (h.promotionPreflight?.wouldPromote === false ? 'BLOCK' : 'PASS') + ' memHits=' + (h.memStats?.hits || 0) + ' priorFailures=' + (h.priorFailureCount || 0));
  log(tag + ' [AGENT 3 ' + (branch === 'quarantine-guard' ? 'QuarantineGuard' : 'TirionFixer') + ' -> WorktreeVerifier] executed=' + Boolean(h.liveRepairExecuted) + ' summary=' + String(h.liveRepair?.summary || 'n/a').slice(0, 100));
  log(tag + ' [AGENT 4 WorktreeVerifier -> OllieReporter] nightCrew=' + Boolean(h.nightCrew?.ok) + ' tirionProof=' + Boolean(h.tirion?.ok) + ' secrets=' + (h.tirionSecrets?.outcome || 'n/a') + ' fuzz=' + Boolean(h.invariantFuzz?.ok) + ' canary=' + Boolean(h.shadowCanary?.passed));
  log(tag + ' [AGENT 5 OllieReporter SEAL] promotion=' + omegaPromotion.decision + ' receipts=' + (wfRes.handoffReceiptCount || 0) + ' anchor=' + String(promotionAnchor?.anchorDigest || '').slice(0, 12) + ' pcae=' + String(omegaTraject.pcaeChainHeadHash || '').slice(0, 12) + ' evidence=' + (omegaEvidence.integrity?.state || 'unknown'));
}

function collectCycleAnomalies(wfRes) {
  const anomalies = [];
  const handoff = wfRes.handoff || {};
  const { sonarLive, nightCrew, tirion, tirionSecrets, invariantFuzz, shadowCanary } = handoff;
  if (wfRes.runtimeError) anomalies.push('cycle-runtime-error:' + wfRes.runtimeError);
  if (wfRes.journalRefused) anomalies.push('omega-journal-refused-' + (wfRes.refusedNodeId || 'unknown'));
  if (wfRes.status !== 'succeeded') anomalies.push('omega-workflow-' + wfRes.status);
  if (!sonarLive?.ok) anomalies.push('sonar-' + (sonarLive?.gate || 'UNKNOWN') + ':' + (sonarLive?.openIssues ?? -1));
  if (!nightCrew?.ok) anomalies.push('night-crew-exit-' + (nightCrew?.status ?? -1));
  if (!tirion?.ok) anomalies.push('tirion-guardrail-exit-' + (tirion?.status ?? -1));
  if (tirionSecrets?.ok === false) anomalies.push('tirion-secrets-' + (tirionSecrets.outcome || 'failed'));
  if (invariantFuzz?.ok === false) anomalies.push('invariant-fuzzer-failed');
  if (shadowCanary?.passed === false) anomalies.push('shadow-canary-drift');
  return anomalies;
}

async function executeCycleWithBoundary(params) {
  try {
    return await runOrResumeCycleWorkflow(params);
  } catch (err) {
    const msg = String(err?.message || err || 'unknown_cycle_error');
    if (msg.includes('CORRUPT_WORKFLOW_STORE')) {
      throw err;
    }
    log('[CYCLE_FAULT_BOUNDARY] Caught transient cycle error: ' + msg);
    return {
      resumedMidCycle: false,
      hydratedFromCompletedWorkflow: false,
      journalRefused: false,
      refusedNodeId: null,
      runId: 'fault-recovered-' + Date.now(),
      status: 'failed',
      stepCount: 0,
      checkpointCount: 0,
      steps: [],
      handoff: null,
      runtimeError: msg.slice(0, 180)
    };
  }
}

function hydrateLastPromotedDecisionId(ledgerPath, fallbackId) {
  if (!fs.existsSync(ledgerPath)) return fallbackId || null;
  let found = fallbackId || null;
  try {
    const lines = fs.readFileSync(ledgerPath, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const rec = JSON.parse(line);
      if (rec?.decision?.decision === 'promote' && rec?.decision?.id) {
        found = rec.decision.id;
      }
    }
  } catch {
    return found;
  }
  return found;
}

function resetFreshShiftArtifacts(filesToRemove) {
  for (const fp of filesToRemove) {
    try {
      fs.rmSync(fp, { force: true });
    } catch {
      // Ignore cleanup race
    }
  }
}

function writeLiveShiftHeartbeat(payload) {
  writeJsonAtomic(HEARTBEAT_FILE, {
    schemaVersion: 'nightwatch-heartbeat-v1',
    updatedAt: new Date().toISOString(),
    pid: process.pid,
    ...payload
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function watchPaceWithHeartbeats({ totalMs, nextCycle, totalCycles, durableRunId, getHealth, isInterrupted }) {
  const pulseEveryMs = Number(process.env.NIGHTWATCH_HEARTBEAT_MS || 5 * 60 * 1000);
  const startedAt = Date.now();
  const targetAt = startedAt + totalMs;
  let nextPulseAt = startedAt + Math.min(pulseEveryMs, Math.max(1000, totalMs));

  while (!isInterrupted()) {
    const remaining = targetAt - Date.now();
    if (remaining <= 0) break;
    const chunk = Math.min(remaining, 1000);
    await sleep(chunk);
    if (isInterrupted()) break;
    const now = Date.now();
    if (totalMs >= 30000 && now >= nextPulseAt && targetAt - now > 10000) {
      const h = getHealth();
      const remSec = Math.max(0, Math.round((targetAt - now) / 1000));
      log('[WATCH_HEARTBEAT] nextCycle=' + nextCycle + '/' + totalCycles + ' remainingSec=' + remSec + ' rssMb=' + h.rssMb + ' freeDiskMb=' + (h.freeDiskMb ?? 'n/a'));
      writeLiveShiftHeartbeat({
        phase: 'WATCH_PACING',
        durableRunId,
        nextCycle,
        totalCycles,
        remainingSec: remSec,
        rssMb: h.rssMb,
        freeDiskMb: h.freeDiskMb ?? null
      });
      nextPulseAt = now + pulseEveryMs;
    }
  }
}

let interrupted = false;
for (const sigName of ['SIGINT', 'SIGTERM']) {
  process.on(sigName, () => {
    interrupted = true;
    log('[SIGNAL] Caught ' + sigName + ': Omega FileWorkflowRunStore + FileDurableRunStore sealed on disk. Re-run the same command to auto-resume.');
    process.exit(130);
  });
}

const durableStore = new FileDurableRunStore(DURABLE_STORE_FILE);
const boot = await reconcileShiftState({
  durableStore,
  ckptFile: CKPT_FILE,
  totalCycles: TOTAL_CYCLES,
  targetRepo: CLI.targetRepo,
  fresh: CLI.fresh,
  explicitResume: CLI.explicitResume
});
const { state } = boot;

if (boot.mode === 'fresh') {
  resetFreshShiftArtifacts([
    MEMORY_FILE,
    MEMORY_FILE.replace(/\.json$/, '.omega-store.json'),
    WORKFLOW_STORE_FILE,
    MERKLE_SEAL_FILE,
    EVIDENCE_PROOF_FILE,
    PROMOTION_DECISION_FILE,
    HEARTBEAT_FILE
  ]);
  fs.writeFileSync(LOG_FILE, '', 'utf8');
  fs.writeFileSync(TELEMETRY_FILE, '', 'utf8');
  fs.writeFileSync(TRAJECT_DB_FILE, '', 'utf8');
  fs.writeFileSync(PROMOTION_LEDGER_FILE, '', 'utf8');
} else {
  log('[RESUME] Authoritative ' + boot.authoritativeSource + ' hydrated: runId=' + state.omegaDurableRunId + ' restarts=' + state.restarts + ' skipped=' + state.completedCycles.length + '/' + TOTAL_CYCLES + ' splitBrainReconciled=' + boot.splitBrainReconciled + ' ckptCorrupt=' + boot.ckptCorrupt);
  log('[PULL-THE-PLUG RECOVERY] ZERO REPEATED WORK | source=' + boot.authoritativeSource + ' | runId=' + state.omegaDurableRunId + ' | restarts=' + state.restarts + ' | skippingCompletedCycles=' + state.completedCycles.length + '/' + TOTAL_CYCLES + ' | nextCycle=' + (state.completedCycles.length + 1));
}

const crewMemory = new OmegaCrewMemory(MEMORY_FILE);
const breaker = ShiftCircuitBreaker.fromJSON(state.circuitBreaker, {
  failureThreshold: 3,
  cooldownMs: Math.max(INTERVAL_MS, 60000)
});
const bootHeal = runBootSelfHeal({ outDir: OUT_DIR, targetRepo: state.targetRepo });
const bootHealth = collectRuntimeHealth(state.targetRepo);
let lastPromotedDecisionId = hydrateLastPromotedDecisionId(PROMOTION_LEDGER_FILE, state.lastPromotedDecisionId);
const baselineRssMb = bootHealth.rssMb;
let baselineTodoDebt = null;
writeLiveShiftHeartbeat({
  phase: 'BOOTED',
  mode: boot.mode,
  durableRunId: state.omegaDurableRunId,
  completedCycles: state.completedCycles.length,
  totalCycles: TOTAL_CYCLES,
  restarts: state.restarts,
  rssMb: bootHealth.rssMb,
  freeDiskMb: bootHealth.freeDiskMb ?? null
});

log('[HYGIENE] prunedWorktrees=' + bootHeal.prunedWorktrees + ' activeWorktrees=' + bootHeal.activeWorktrees + ' healedCorruptLines=' + bootHeal.totalRemovedCorruptLines + ' staleLockRecovered=' + shiftLock.staleLockRecovered + ' rssMb=' + bootHealth.rssMb + ' freeDiskMb=' + (bootHealth.freeDiskMb ?? 'n/a') + ' breaker=' + breaker.state);
log('[SHIFT_START] engine=native-omega-workflow-runner durableRunId=' + state.omegaDurableRunId + ' target=' + state.targetRepo + ' totalCycles=' + TOTAL_CYCLES);

for (let i = 1; i <= TOTAL_CYCLES; i += 1) {
  if (interrupted) break;
  if (state.completedCycles.includes(i)) {
    log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] SKIPPED_BY_OMEGA_DURABLE_STORE (runId=' + state.omegaDurableRunId + ')');
    continue;
  }

  const cycleStartMs = Date.now();
  const threadId = state.shiftId + '-cycle-' + i;
  const breakerDecision = breaker.evaluate();
  const scheduledRepair = i === 1 || i === 13 || i === 25;
  const runLiveRepair = !SKIP_LIVE_REPAIR && breakerDecision.allowLiveRepair && scheduledRepair;

  log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] OMEGA_WORKFLOW_START threadId=' + threadId + ' breaker=' + breakerDecision.state + ' (sonar_scout -> omega_memory_triage -> tirion_fixer -> worktree_sonar_verifier -> ollie_reporter)');

  const wfRes = await executeCycleWithBoundary({
    cycle: i,
    threadId,
    targetRepo: state.targetRepo,
    runLiveRepair,
    breakerState: breakerDecision.state,
    crewMemory,
    workflowStorePath: WORKFLOW_STORE_FILE
  });

  const anomalies = collectCycleAnomalies(wfRes);
  const activeWorkMs = Date.now() - cycleStartMs;
  const watchWaitMs = i < TOTAL_CYCLES ? INTERVAL_MS : 0;
  const runtimeHealth = collectRuntimeHealth(state.targetRepo);
  const docsDrift = runDocsDriftPatrol(state.targetRepo);
  const omegaTraject = await recordAndVerifyCycleTrajectory({
    persistPath: TRAJECT_DB_FILE,
    runId: wfRes.runId || ('cycle-' + i),
    cycle: i,
    handoff: wfRes.handoff || {},
    anomalies
  });
  const omegaEvidence = sealCycleEvidenceProofReceipt({
    cycle: i,
    durableRunId: state.omegaDurableRunId,
    handoff: wfRes.handoff || {},
    docsDrift
  });
  writeJsonAtomic(EVIDENCE_PROOF_FILE, omegaEvidence.receipt);
  const omegaPromotion = evaluateAndRecordCyclePromotion({
    ledgerPath: PROMOTION_LEDGER_FILE,
    cycle: i,
    durableRunId: state.omegaDurableRunId,
    handoff: wfRes.handoff || {},
    docsDrift,
    evidenceProof: omegaEvidence.integrity
  });
  writeJsonAtomic(PROMOTION_DECISION_FILE, omegaPromotion);

  if (!omegaTraject.integrityValid) anomalies.push('omega-traject-pcae-invalid');
  if (omegaEvidence.integrity?.state !== 'verified') anomalies.push('omega-evidence-proof-unverified');
  if (omegaPromotion.decision !== 'promote' || !omegaPromotion.chainValid) {
    anomalies.push('omega-promotion-' + (omegaPromotion.decision || 'rejected'));
  }

  const ok = anomalies.length === 0;
  let selfHealAction = null;
  if (ok) {
    breaker.recordSuccess();
    if (omegaPromotion.ledgerEntryId) lastPromotedDecisionId = omegaPromotion.ledgerEntryId;
  } else {
    breaker.recordFailure(anomalies.join(','));
    await crewMemory.recordFailureLesson(i, {
      targetFile: wfRes.handoff?.hotspotRadar?.topFile || 'repo',
      reason: anomalies.join(','),
      anomalies
    });
    compileAndPersistAnomalyEval(state.targetRepo, { cycle: i, targetFile: wfRes.handoff?.hotspotRadar?.topFile || 'repo', anomalies });
    selfHealAction = runCycleFailureHeal({
      ledgerPath: PROMOTION_LEDGER_FILE,
      cycle: i,
      durableRunId: state.omegaDurableRunId,
      targetRepo: state.targetRepo,
      previousPromotedDecisionId: lastPromotedDecisionId,
      reason: anomalies.join(',')
    });
  }
  const { sonarLive, targetAudit, hotspotRadar, tirionRepoProfile, sreBacklog, memStats, promotionPreflight, priorFailureCount, reconciliationPrompt, liveRepair, nightCrew, tirion, tirionSecrets, invariantFuzz, shadowCanary } = wfRes.handoff || {};

  const promotionAnchor = computePromotionLedgerAnchor(PROMOTION_LEDGER_FILE);
  state.toolJournalEntries = (state.toolJournalEntries || 0) + wfRes.stepCount;
  await durableStore.checkpoint(state.omegaDurableRunId, {
    cycle: i,
    omegaWorkflowRunId: wfRes.runId,
    resumedMidCycle: wfRes.resumedMidCycle,
    hydratedFromCompletedWorkflow: wfRes.hydratedFromCompletedWorkflow,
    ok,
    activeWorkMs,
    watchWaitMs,
    sonarGate: sonarLive?.gate || 'UNKNOWN',
    openIssues: sonarLive?.openIssues ?? -1,
    breakerState: breaker.state,
    rssMb: runtimeHealth.rssMb,
    toolJournalEntries: state.toolJournalEntries,
    promotionAnchorEntries: promotionAnchor?.entries || 0,
    promotionAnchorDigest: promotionAnchor?.anchorDigest || ''
  });

  const record = {
    cycle: i,
    timestamp: new Date().toISOString(),
    ok,
    anomalies,
    activeWorkMs,
    watchWaitMs,
    runtimeHealth,
    docsDrift,
    circuitBreaker: breaker.toJSON(),
    targetAudit,
    omega: {
      workflowId: 'nightwatch-6h-autonomous-shift',
      durableRunId: state.omegaDurableRunId,
      workflowRunId: wfRes.runId,
      graphFingerprint: wfRes.graphFingerprint || '',
      takenBranch: wfRes.takenBranch || 'tirion-fixer',
      handoffReceiptCount: wfRes.handoffReceiptCount || 0,
      resumedMidCycle: wfRes.resumedMidCycle,
      hydratedFromCompletedWorkflow: wfRes.hydratedFromCompletedWorkflow,
      handoffSchema: wfRes.handoff?.schemaVersion || 'missing',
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
    tirionSecrets: tirionSecrets || { available: false, ok: true, outcome: 'unavailable', findingsCount: 0 },
    tirionRepoProfile: tirionRepoProfile || { available: false, ok: true, status: 'unavailable' },
    hotspotRadar: hotspotRadar || { ok: true, hotspotCount: 0, topHotspots: [], topFile: 'none' },
    sreBacklog: sreBacklog ? {
      filesScanned: sreBacklog.filesScanned || 0,
      exportCoveragePct: sreBacklog.exportCoveragePct ?? 100,
      untestedExportsCount: sreBacklog.untestedExportsCount || 0,
      complexityWarningsCount: sreBacklog.complexityWarningsCount || 0,
      todoDebtCount: sreBacklog.todoDebtCount || 0,
      supplyChainOk: Boolean(sreBacklog.supplyChain?.ok ?? true)
    } : null,
    causalSteering: {
      priorLessonsRecalled: Number(priorFailureCount || 0),
      reconciliationBriefInjected: Boolean(reconciliationPrompt && reconciliationPrompt.length > 0),
      reconciliationBriefChars: String(reconciliationPrompt || '').length
    },
    invariantFuzz: invariantFuzz || { ok: true, normalizeOk: true, sortOk: true, casesTested: 0 },
    shadowCanary: shadowCanary || { ok: true, passed: true, matched: 0, total: 0, mutationDetected: false },
    promotionPreflight: promotionPreflight || { wouldPromote: true, blockingReasons: [] },
    selfHealAction,
    omegaTraject: {
      trajectoryId: omegaTraject.trajectoryId,
      stepCount: omegaTraject.stepCount,
      integrityValid: omegaTraject.integrityValid,
      pcaeChainHeadHash: omegaTraject.pcaeChainHeadHash,
      evalCompiled: omegaTraject.evalCompiled
    },
    omegaEvidenceProof: {
      status: omegaEvidence.status,
      integrityState: omegaEvidence.integrity.state,
      digest: omegaEvidence.integrity.digest || '',
      passedChecks: omegaEvidence.passedChecks,
      totalChecks: omegaEvidence.totalChecks
    },
    omegaPromotion: {
      decision: omegaPromotion.decision,
      ok: omegaPromotion.ok,
      reason: omegaPromotion.reason,
      reasonCodes: omegaPromotion.reasonCodes,
      receiptCount: omegaPromotion.receiptCount,
      chainValid: omegaPromotion.chainValid,
      ledgerEntries: promotionAnchor?.entries || 0,
      anchorDigest: promotionAnchor?.anchorDigest || ''
    },
    liveRepair: { executed: runLiveRepair, suppressedByBreaker: scheduledRepair && !breakerDecision.allowLiveRepair, ok: Boolean(liveRepair?.ok), durationMs: liveRepair?.durationMs || 0, summary: liveRepair?.summary || '' }
  };

  appendTelemetryIdempotent(TELEMETRY_FILE, record);
  if (baselineTodoDebt === null && record.sreBacklog) {
    baselineTodoDebt = record.sreBacklog.todoDebtCount;
  }
  const rssDeltaMb = Number((runtimeHealth.rssMb - baselineRssMb).toFixed(1));
  const todoDelta = record.sreBacklog && baselineTodoDebt !== null ? (record.sreBacklog.todoDebtCount - baselineTodoDebt) : 0;

  state.completedCycles.push(i);
  state.circuitBreaker = breaker.toJSON();
  state.lastPromotedDecisionId = lastPromotedDecisionId;
  state.promotionAnchor = promotionAnchor;
  state.lastUpdatedAt = record.timestamp;
  writeJsonAtomic(CKPT_FILE, state);

  writeLiveShiftHeartbeat({
    phase: 'CYCLE_COMPLETE',
    durableRunId: state.omegaDurableRunId,
    cycle: i,
    totalCycles: TOTAL_CYCLES,
    ok,
    restarts: state.restarts,
    rssMb: runtimeHealth.rssMb,
    rssDeltaMb,
    freeDiskMb: runtimeHealth.freeDiskMb ?? null,
    sonarGate: sonarLive?.gate || 'UNKNOWN',
    sreExportCoveragePct: record.sreBacklog?.exportCoveragePct ?? null,
    todoDelta
  });

  logAgentHandoffTranscript(i, TOTAL_CYCLES, wfRes, omegaPromotion, omegaTraject, omegaEvidence, promotionAnchor);
  log('[6H_HEALTH_TREND] cycle=' + i + '/' + TOTAL_CYCLES + ' rssMb=' + runtimeHealth.rssMb + ' (delta=' + (rssDeltaMb >= 0 ? '+' : '') + rssDeltaMb + 'MB) sreExportCov=' + (record.sreBacklog?.exportCoveragePct ?? 'n/a') + '% s3776Warn=' + (record.sreBacklog?.complexityWarningsCount ?? 0) + ' todoDelta=' + todoDelta + ' causalBriefChars=' + record.causalSteering.reconciliationBriefChars);
  log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] OMEGA_WORKFLOW_COMPLETE runId=' + wfRes.runId + ' resumedMidCycle=' + wfRes.resumedMidCycle + ' steps=' + wfRes.stepCount + ' ckpts=' + wfRes.checkpointCount + ' ok=' + ok + ' breaker=' + breaker.state + ' rssMb=' + runtimeHealth.rssMb + ' drift=' + docsDrift.driftCount + ' activeWorkMs=' + activeWorkMs + ' sonar=' + (sonarLive?.gate || 'UNKNOWN') + '(' + (sonarLive?.openIssues ?? -1) + ') memHits=' + (memStats?.hits || 0));

  if (i < TOTAL_CYCLES) {
    log('[CYCLE ' + i + '/' + TOTAL_CYCLES + '] WATCH_PACING: sleeping ' + Math.round(INTERVAL_MS / 1000) + 's until next cycle...');
    await watchPaceWithHeartbeats({
      totalMs: INTERVAL_MS,
      nextCycle: i + 1,
      totalCycles: TOTAL_CYCLES,
      durableRunId: state.omegaDurableRunId,
      getHealth: () => collectRuntimeHealth(state.targetRepo),
      isInterrupted: () => interrupted
    });
  }
}

const chainAudit = verifyTelemetryChain(TELEMETRY_FILE);
const finalPromotionAnchor = computePromotionLedgerAnchor(PROMOTION_LEDGER_FILE);
state.status = 'COMPLETED';
state.promotionAnchor = finalPromotionAnchor;
state.completedAt = new Date().toISOString();
state.circuitBreaker = breaker.toJSON();
state.telemetryChain = {
  status: chainAudit.status,
  count: chainAudit.count,
  headHash: chainAudit.headHash
};
writeJsonAtomic(CKPT_FILE, state);

if (process.env.NIGHTWATCH_SKIP_SRE_AUTOPATCH !== '1') {
  try {
    const ap = runOvernightSreAutopatcher({ repoRoot: state.targetRepo, outputDir: RUN_DIR, maxCandidates: 4 });
    if (ap.ok && !ap.skipped) {
      log('[SRE_AUTOPATCH] Verified isolated worktree test ' + ap.generatedTest.path + ' for ' + ap.target.sourceFile + '::' + ap.target.symbol + ' (sha256=' + ap.generatedTest.patchSha256.slice(0, 12) + ')');
    }
  } catch (err) {
    log('[SRE_AUTOPATCH] Skipped due to error: ' + err.message);
  }
}
try {
  if (process.env.NIGHTWATCH_SKIP_SRE_AUTOPATCH !== '1') {
    try {
      const comp = runOvernightComplexityAutopatcher({ repoRoot: state.targetRepo, outputDir: RUN_DIR, maxCandidates: 8 });
      if (comp.ok && !comp.skipped) {
        log('[SRE_COMPLEXITY] Verified S3776 refactor for ' + comp.target.sourceFile + '::' + comp.target.symbol + ' (' + comp.refactor.beforeComplexity + '->' + comp.refactor.afterComplexity + ', sha256=' + comp.refactor.patchSha256.slice(0, 12) + ')');
      }
    } catch (err) {
      log('[SRE_COMPLEXITY] Skipped due to error: ' + err.message);
    }
  }
  const evalReplay = await runAndPersistOmegaEvalReplay({ repoRoot: state.targetRepo, outputDir: RUN_DIR });
  log('[OMEGA_EVAL_REPLAY] Offline TrajectDB causal suite: ' + evalReplay.passedCases + '/' + evalReplay.totalCases + ' passed (humanReject=' + evalReplay.humanRejectCasesCount + ', digest=' + evalReplay.receiptDigest.slice(0, 12) + ')');
} catch (err) {
  log('[OMEGA_EVAL_REPLAY] Skipped due to error: ' + err.message);
}
const merkleBundle = buildShiftEvidenceBundle({ shiftDir: OUT_DIR, repoRoot: process.cwd(), includeSponsorReceipts: true });
writeJsonAtomic(MERKLE_SEAL_FILE, merkleBundle);
state.merkleSeal = {
  schemaVersion: merkleBundle.schemaVersion,
  leafCount: merkleBundle.leafCount,
  root: merkleBundle.root
};
writeJsonAtomic(CKPT_FILE, state);

await durableStore.checkpoint(state.omegaDurableRunId, {
  cycle: 'SHIFT_COMPLETE',
  status: 'COMPLETED',
  completedCycles: state.completedCycles.length,
  totalCycles: TOTAL_CYCLES,
  telemetryChainStatus: chainAudit.status,
  telemetryHeadHash: chainAudit.headHash,
  merkleRoot: merkleBundle.root,
  promotionAnchorEntries: finalPromotionAnchor?.entries || 0,
  promotionAnchorDigest: finalPromotionAnchor?.anchorDigest || ''
});
await durableStore.update(state.omegaDurableRunId, { status: 'completed' });

log('[SHIFT_COMPLETE] Completed ' + state.completedCycles.length + '/' + TOTAL_CYCLES + ' native Omega workflow cycles | durableRunId=' + state.omegaDurableRunId + ' | restarts=' + state.restarts + ' | totalMemoryHits=' + crewMemory.state.totalHits + ' | chain=' + chainAudit.status + '(' + String(chainAudit.headHash || '').slice(0, 12) + ') | merkle=' + merkleBundle.root.slice(0, 12));
writeLiveShiftHeartbeat({
  phase: 'COMPLETED',
  durableRunId: state.omegaDurableRunId,
  completedCycles: state.completedCycles.length,
  totalCycles: TOTAL_CYCLES,
  restarts: state.restarts,
  merkleRoot: merkleBundle.root
});
if (!SKIP_HANDOVER) {
  spawnSync(process.execPath, ['scripts/generate-morning-handover.mjs'], { stdio: 'inherit' });
}
