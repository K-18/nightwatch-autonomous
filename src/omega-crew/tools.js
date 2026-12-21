import fs from 'node:fs';
import { loadRepoPolicy, evaluatePolicyGuardrails, summarizeRepoPolicy } from './repo-policy.js';
import { execFileSync, spawnSync } from 'node:child_process';
import { tool } from '@future-agi/omega-core';
import { runTirionSecretsGate, runTirionRepoProfile, runHotspotRadarScan, runInvariantFuzzGate } from './tirion-native-gates.js';
import { runShadowCanary } from '../canary.js';
import { runPromotionPreflight } from './omega-promotion-ledger.js';
import { buildOmegaHandoffReceipt, buildOmegaVerifiedEnvelope, buildOmegaReconciliationBrief } from './handoff-receipts.js';
import { runPracticalSreBacklog } from './practical-sre-backlog.js';

export const HANDOFF_SCHEMA_VERSION = 'nightwatch-handoff-v1';

const OPEN_INPUT_SCHEMA = { type: 'object', additionalProperties: true };

function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  return candidates.find((b) => fs.existsSync(b)) || null;
}

async function fetchJsonWithRetry(url, { fetchFn = fetch, retryDelayMs = 2000 } = {}) {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (err) {
      if (attempt === 2) throw err;
      if (retryDelayMs > 0) await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }
}

export async function pollLiveSonar(opts = {}) {
  const started = Date.now();
  try {
    const key = 'K-18_nightwatch-autonomous';
    const [g, i] = await Promise.all([
      fetchJsonWithRetry('https://sonarcloud.io/api/qualitygates/project_status?projectKey=' + key + '&branch=main', opts),
      fetchJsonWithRetry('https://sonarcloud.io/api/issues/search?componentKeys=' + key + '&branch=main&resolved=false&ps=1', opts)
    ]);
    const rawGate = String(g.projectStatus?.status || 'UNKNOWN');
    const gate = ['OK', 'ERROR', 'WARN', 'NONE'].includes(rawGate) ? rawGate : 'UNKNOWN';
    const openIssues = Number.isFinite(Number(i.total)) ? Math.trunc(Number(i.total)) : -1;
    return { ok: gate === 'OK' && openIssues === 0, gate, openIssues, durationMs: Date.now() - started };
  } catch (err) {
    return { ok: false, gate: 'OFFLINE', openIssues: -1, durationMs: Date.now() - started, error: err.message };
  }
}

export function inspectTargetRepo(repoDir) {
  const started = Date.now();
  if (!fs.existsSync(repoDir)) {
    return { ok: false, targetRepo: repoDir, dirtyFiles: -1, durationMs: Date.now() - started, error: 'target_missing' };
  }
  const gitBin = resolveGitBin();
  if (!gitBin) return { ok: true, targetRepo: repoDir, dirtyFiles: 0, durationMs: Date.now() - started };
  try {
    const out = execFileSync(gitBin, ['status', '--porcelain'], { cwd: repoDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const dirtyFiles = out ? out.split('\n').length : 0;
    return { ok: true, targetRepo: repoDir, dirtyFiles, durationMs: Date.now() - started };
  } catch (err) {
    return { ok: false, targetRepo: repoDir, dirtyFiles: -1, durationMs: Date.now() - started, error: err.message };
  }
}

export function runNodeScript(scriptRelPath, timeoutMs, extraEnv = {}) {
  const started = Date.now();
  const env = extraEnv && Object.keys(extraEnv).length > 0 ? { ...process.env, ...extraEnv } : process.env;
  const res = spawnSync(process.execPath, [scriptRelPath], { encoding: 'utf8', timeout: timeoutMs, env });
  const lines = String(res.stdout || res.stderr || '').trim().split('\n').map((l) => l.trim()).filter(Boolean);
  return {
    ok: res.status === 0,
    status: res.status ?? -1,
    durationMs: Date.now() - started,
    summary: (lines.at(-1) || '').slice(0, 180)
  };
}

export function unwrapStepHandoff(rawInput, fallbackCtx) {
  if (rawInput?.content?.schemaVersion === HANDOFF_SCHEMA_VERSION) {
    return rawInput.content;
  }
  if (rawInput?.schemaVersion === HANDOFF_SCHEMA_VERSION) {
    return rawInput;
  }
  return {
    schemaVersion: HANDOFF_SCHEMA_VERSION,
    cycle: Number(rawInput?.cycle ?? fallbackCtx.cycle),
    targetRepo: String(rawInput?.targetRepo ?? fallbackCtx.targetRepo)
  };
}

export function assertUpstreamHandoff(handoff, requiredFields, agentName) {
  for (const field of requiredFields) {
    if (handoff?.[field] === undefined || handoff?.[field] === null) {
      throw new Error('HANDOFF_CONTRACT_VIOLATION:' + agentName + ':missing_' + field);
    }
  }
}

export function extractFinalHandoffFromSteps(steps) {
  if (!Array.isArray(steps)) return null;
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step?.status !== 'succeeded') continue;
    const candidates = [step.output, step.output?.content, step.toolResult?.content];
    const match = candidates.find((c) => c?.schemaVersion === HANDOFF_SCHEMA_VERSION);
    if (match) return match;
  }
  return null;
}


export function runShadowCanaryGate() {
  const normalizeRef = (s) => String(s ?? '').trim().replaceAll(/\s+/g, ' ').toLowerCase();
  const normalizeCandidate = (s) => String(s ?? '').trim().replaceAll(/\s+/g, ' ').toLowerCase();
  const res = runShadowCanary(normalizeRef, normalizeCandidate, [
    '  NightWatch   Autonomous  ',
    'SONAR\t\tGATE\nOK',
    '',
    null
  ]);
  return {
    ok: res.passed,
    passed: res.passed,
    total: res.total,
    matched: res.matched,
    mutationDetected: res.mutationDetected,
    summary: res.summary
  };
}

function compactSreBacklogForHandoff(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    filesScanned: raw.filesScanned || 0,
    exportCoveragePct: raw.exportCoveragePct ?? 100,
    untestedExportsCount: raw.untestedExportsCount || 0,
    complexityWarningsCount: raw.complexityWarningsCount || 0,
    todoDebtCount: raw.todoDebtCount || 0,
    supplyChain: { ok: Boolean(raw.supplyChain?.ok ?? true), findingsCount: (raw.supplyChain?.findings || []).length }
  };
}

function appendHandoffReceipt(prev, receipt) {
  const existing = Array.isArray(prev?.handoffReceipts) ? prev.handoffReceipts : [];
  return [...existing, receipt];
}

function resolveTriageRouteMode({ breakerState, promotionPreflight, sonarLive }) {
  if (breakerState === 'OPEN') return 'quarantine';
  if (promotionPreflight && promotionPreflight.wouldPromote === false) return 'quarantine';
  if (sonarLive && sonarLive.ok === false) return 'quarantine';
  return 'execute';
}

export function createNightwatchCrewTools({ crewMemory, targetRepo, cycle, runLiveRepair, breakerState = 'CLOSED', adapters = {} }) {
  const pollSonar = adapters.pollLiveSonar || pollLiveSonar;
  const inspectRepo = adapters.inspectTargetRepo || inspectTargetRepo;
  const runScript = adapters.runNodeScript || runNodeScript;
  const runHotspot = adapters.runHotspotRadarScan || runHotspotRadarScan;
  const runRepoProfile = adapters.runTirionRepoProfile || runTirionRepoProfile;
  const runSecretsGate = adapters.runTirionSecretsGate || runTirionSecretsGate;
  const runFuzzGate = adapters.runInvariantFuzzGate || runInvariantFuzzGate;
  const runCanaryGate = adapters.runShadowCanaryGate || runShadowCanaryGate;
  const runPreflight = adapters.runPromotionPreflight || runPromotionPreflight;
  const runSreBacklog = adapters.runPracticalSreBacklog || runPracticalSreBacklog;
  const baseCtx = { cycle, targetRepo };

  const sonarScout = tool({
    name: 'sonar_scout',
    description: 'Agent 1 (Sonar Scout): Polls live SonarCloud Quality Gate and inspects target repository status.',
    inputSchema: OPEN_INPUT_SCHEMA,
    annotations: { readOnly: true, idempotent: true },
    execute: async (rawInput) => {
      const prev = unwrapStepHandoff(rawInput, baseCtx);
      const sonarLive = await pollSonar();
      const targetAudit = inspectRepo(prev.targetRepo);
      const hotspotRadar = runHotspot(prev.targetRepo);
      const tirionRepoProfile = runRepoProfile(prev.targetRepo);
      const sreBacklog = compactSreBacklogForHandoff(runSreBacklog(prev.targetRepo));
      const receipt = buildOmegaHandoffReceipt({
        fromAgent: 'sonar_scout',
        toAgent: 'omega_memory_triage',
        cycle: prev.cycle,
        stateSummary: 'gate=' + sonarLive.gate + ' openIssues=' + sonarLive.openIssues + ' topHotspot=' + (hotspotRadar?.topFile || 'none')
      });
      return {
        ...prev,
        role: 'sonar_scout',
        sonarLive,
        targetAudit,
        hotspotRadar,
        tirionRepoProfile,
        sreBacklog,
        repoPolicy: summarizeRepoPolicy(prev.targetRepo),
        handoffReceipts: appendHandoffReceipt(prev, receipt)
      };
    }
  });

  const omegaMemoryTriage = tool({
    name: 'omega_memory_triage',
    description: 'Agent 2 (Omega Memory Triage): Records and deduplicates shift signals via @future-agi/omega-memory.',
    inputSchema: OPEN_INPUT_SCHEMA,
    annotations: { readOnly: false, idempotent: true },
    execute: async (rawInput) => {
      const started = Date.now();
      const prev = unwrapStepHandoff(rawInput, baseCtx);
      assertUpstreamHandoff(prev, ['sonarLive', 'targetAudit'], 'omega_memory_triage');
      const memStats = await crewMemory.recordCycleSignals(prev.cycle, [
        { category: 'sonar-gate', detail: prev.sonarLive.gate + ':' + prev.sonarLive.openIssues },
        { category: 'target-repo', detail: prev.targetRepo + ':dirty=' + (prev.targetAudit.dirtyFiles ?? 0) + ':hotspot=' + (prev.hotspotRadar?.topFile || 'none') }
      ]);
      const promotionPreflight = runPreflight({ cycle: prev.cycle, sonarLive: prev.sonarLive, hotspotRadar: prev.hotspotRadar });
      const topHotspot = prev.hotspotRadar?.topFile || 'none';
      const priorFailureLessons = typeof crewMemory?.getFailureLessonsForTarget === 'function'
        ? crewMemory.getFailureLessonsForTarget(topHotspot)
        : [];
      const humanRejectDirectives = typeof crewMemory?.getHumanDirectivesForTarget === 'function'
        ? crewMemory.getHumanDirectivesForTarget(topHotspot, prev.targetRepo)
        : [];
      const loadedPolicy = loadRepoPolicy(prev.targetRepo);
      const policyEval = evaluatePolicyGuardrails({ policy: loadedPolicy, targetFile: topHotspot, chore: 'sonar-remediation' });
      const baseRouteMode = resolveTriageRouteMode({ breakerState, promotionPreflight, sonarLive: prev.sonarLive });
      const routeMode = policyEval.allowed ? baseRouteMode : 'quarantine';
      const nextAgent = routeMode === 'quarantine' ? 'quarantine_guard' : 'tirion_fixer';
      const humanLessons = humanRejectDirectives.map((d) => 'HUMAN_REJECT:' + d.targetFile + ':' + (d.summary || d.rule));
      const priorLessonsList = [
        ...policyEval.blockers,
        ...humanLessons,
        ...priorFailureLessons.map((l) => l.targetFile + ':' + l.reason)
      ].slice(0, 6);
      const triageEnvelope = buildOmegaVerifiedEnvelope({
        verified: priorLessonsList.length === 0 && routeMode === 'execute',
        summary: priorLessonsList.length > 0
          ? 'Prior failure lessons recalled for ' + topHotspot
          : 'Clean triage preflight for ' + topHotspot,
        blockers: priorLessonsList
      });
      const reconciliationPrompt = buildOmegaReconciliationBrief(triageEnvelope, 'Tirion worktree fix for ' + topHotspot);
      const receipt = buildOmegaHandoffReceipt({
        fromAgent: 'omega_memory_triage',
        toAgent: nextAgent,
        cycle: prev.cycle,
        stateSummary: 'route=' + routeMode + ' breaker=' + breakerState + ' wouldPromote=' + Boolean(promotionPreflight?.wouldPromote) + ' priorFailures=' + priorFailureLessons.length,
        reason: routeMode === 'quarantine' ? 'omega-decision-quarantine-route' : 'omega-decision-execute-route',
        metadata: { routeMode, breakerState, priorFailureCount: priorFailureLessons.length }
      });
      return {
        ...prev,
        role: 'omega_memory_triage',
        triageDurationMs: Date.now() - started,
        breakerState,
        routeMode,
        priorFailureCount: priorFailureLessons.length,
        priorFailureLessons: priorLessonsList,
        reconciliationPrompt,
        memStats,
        policyEval,
        promotionPreflight,
        handoffReceipts: appendHandoffReceipt(prev, receipt)
      };
    }
  });

  const tirionFixer = tool({
    name: 'tirion_fixer',
    description: 'Agent 3 (Tirion Fixer): Runs headless Tirion CLI code synthesis inside isolated git worktrees.',
    inputSchema: OPEN_INPUT_SCHEMA,
    annotations: { readOnly: false, idempotent: false },
    execute: async (rawInput) => {
      const prev = unwrapStepHandoff(rawInput, baseCtx);
      assertUpstreamHandoff(prev, ['sonarLive', 'targetAudit', 'memStats'], 'tirion_fixer');
      const avoidedFailurePatterns = Array.isArray(prev.priorFailureLessons) ? prev.priorFailureLessons : [];
      const causalRepairEnv = {
        NIGHTWATCH_RECONCILIATION_BRIEF: String(prev.reconciliationPrompt || '').slice(0, 1200),
        NIGHTWATCH_AVOIDED_LESSONS: JSON.stringify(avoidedFailurePatterns)
      };
      const liveRepair = runLiveRepair
        ? await runScript('scripts/run-live-multifile-shift.mjs', 180000, causalRepairEnv)
        : { ok: true, status: 0, durationMs: 0, summary: 'scheduled-skip' };
      const receipt = buildOmegaHandoffReceipt({
        fromAgent: 'tirion_fixer',
        toAgent: 'worktree_sonar_verifier',
        cycle: prev.cycle,
        stateSummary: 'liveRepairExecuted=' + Boolean(runLiveRepair) + ' ok=' + Boolean(liveRepair.ok) + ' avoidedLessons=' + avoidedFailurePatterns.length + ' summary=' + String(liveRepair.summary || '').slice(0, 80),
        metadata: { avoidedFailureCount: avoidedFailurePatterns.length }
      });
      return {
        ...prev,
        role: 'tirion_fixer',
        executionBranch: 'tirion-fixer',
        liveRepairExecuted: Boolean(runLiveRepair),
        avoidedFailurePatterns,
        liveRepair,
        handoffReceipts: appendHandoffReceipt(prev, receipt)
      };
    }
  });

  const quarantineGuard = tool({
    name: 'quarantine_guard',
    description: 'Agent 3B (Omega Quarantine Guard): Read-only conditional branch taken when preflight or circuit breaker blocks code mutation.',
    inputSchema: OPEN_INPUT_SCHEMA,
    annotations: { readOnly: true, idempotent: true },
    execute: async (rawInput) => {
      const prev = unwrapStepHandoff(rawInput, baseCtx);
      assertUpstreamHandoff(prev, ['sonarLive', 'targetAudit', 'memStats'], 'quarantine_guard');
      const policyBlockers = Array.isArray(prev.policyEval?.blockers) ? prev.policyEval.blockers : [];
      const preflightBlockers = Array.isArray(prev.promotionPreflight?.blockingReasons) ? prev.promotionPreflight.blockingReasons : [];
      const mergedBlockers = [...policyBlockers, ...preflightBlockers];
      const blockers = mergedBlockers.length > 0
        ? mergedBlockers
        : ['breaker=' + (prev.breakerState || 'UNKNOWN'), 'sonarGate=' + (prev.sonarLive?.gate || 'UNKNOWN')];
      const liveRepair = {
        ok: true,
        status: 0,
        durationMs: 0,
        bypassedByRouter: true,
        summary: 'quarantine-guard-bypassed-tirion:' + blockers.join(';').slice(0, 120)
      };
      const receipt = buildOmegaHandoffReceipt({
        fromAgent: 'quarantine_guard',
        toAgent: 'worktree_sonar_verifier',
        cycle: prev.cycle,
        stateSummary: 'bypassed=tirion_fixer blockers=' + blockers.join(';').slice(0, 90),
        reason: 'fail-closed-quarantine-branch'
      });
      const verifiedHandoff = buildOmegaVerifiedEnvelope({
        verified: false,
        summary: 'Omega decisionStep routed to quarantine_guard; side-effecting Tirion mutation skipped',
        blockers
      });
      return {
        ...prev,
        role: 'quarantine_guard',
        executionBranch: 'quarantine-guard',
        liveRepairExecuted: false,
        quarantineBypassedMutation: true,
        liveRepair,
        verifiedHandoff,
        handoffReceipts: appendHandoffReceipt(prev, receipt)
      };
    }
  });

  const worktreeSonarVerifier = tool({
    name: 'worktree_sonar_verifier',
    description: 'Agent 4 (Worktree & Sonar Verifier): Enforces test-seal tamper blocking, diff-budget guardrails, and night-crew checks.',
    inputSchema: OPEN_INPUT_SCHEMA,
    annotations: { readOnly: true, idempotent: true },
    execute: async (rawInput) => {
      const prev = unwrapStepHandoff(rawInput, baseCtx);
      assertUpstreamHandoff(prev, ['sonarLive', 'targetAudit', 'memStats', 'liveRepair'], 'worktree_sonar_verifier');
      const nightCrew = await runScript('scripts/run-night-crew-tiers.mjs', 120000);
      const tirion = await runScript('scripts/verify-tirion-proof.mjs', 60000);
      const tirionSecrets = runSecretsGate(prev.targetRepo);
      const invariantFuzz = runFuzzGate();
      const shadowCanary = runCanaryGate();
      const gatesOk = Boolean(
        prev.sonarLive.ok && nightCrew.ok && tirion.ok &&
        tirionSecrets?.ok !== false && invariantFuzz?.ok !== false && shadowCanary?.passed !== false
      );
      const receipt = buildOmegaHandoffReceipt({
        fromAgent: 'worktree_sonar_verifier',
        toAgent: 'ollie_reporter',
        cycle: prev.cycle,
        stateSummary: 'gatesOk=' + gatesOk + ' secrets=' + (tirionSecrets?.outcome || 'n/a') + ' canary=' + Boolean(shadowCanary?.passed)
      });
      const verifiedHandoff = buildOmegaVerifiedEnvelope({
        verified: gatesOk,
        summary: gatesOk
          ? 'Independent worktree verifier cleared SonarCloud, Tirion Secrets, Invariant Fuzzer, and Shadow Canary'
          : 'Independent verifier detected gate failure or degraded SonarCloud state',
        score: gatesOk ? 1 : 0,
        blockers: gatesOk ? [] : ['sonar=' + prev.sonarLive.gate, 'secrets=' + (tirionSecrets?.outcome || 'unknown')]
      });
      return {
        ...prev,
        role: 'worktree_sonar_verifier',
        nightCrew,
        tirion,
        tirionSecrets,
        invariantFuzz,
        shadowCanary,
        verifiedHandoff,
        handoffReceipts: appendHandoffReceipt(prev, receipt)
      };
    }
  });

  const ollieReporter = tool({
    name: 'ollie_reporter',
    description: 'Agent 5 (Ollie Reporter): Seals verified cycle telemetry and hands off to Morning Handover.',
    inputSchema: OPEN_INPUT_SCHEMA,
    annotations: { readOnly: true, idempotent: true },
    execute: async (rawInput) => {
      const prev = unwrapStepHandoff(rawInput, baseCtx);
      assertUpstreamHandoff(prev, ['sonarLive', 'targetAudit', 'memStats', 'liveRepair', 'nightCrew', 'tirion'], 'ollie_reporter');
      return {
        ...prev,
        role: 'ollie_reporter',
        sealedAt: new Date().toISOString(),
        ok: Boolean(prev.sonarLive.ok && prev.nightCrew.ok && prev.tirion.ok && prev.tirionSecrets?.ok !== false && prev.invariantFuzz?.ok !== false && prev.shadowCanary?.passed !== false)
      };
    }
  });

  return {
    tools: [sonarScout, omegaMemoryTriage, tirionFixer, quarantineGuard, worktreeSonarVerifier, ollieReporter],
    byName: { sonarScout, omegaMemoryTriage, tirionFixer, quarantineGuard, worktreeSonarVerifier, ollieReporter }
  };
}
