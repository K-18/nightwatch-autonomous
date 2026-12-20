import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tool } from '@future-agi/omega-core';
import { runTirionSecretsGate, runTirionRepoProfile, runHotspotRadarScan, runInvariantFuzzGate } from './tirion-native-gates.js';
import { runShadowCanary } from '../canary.js';
import { runPromotionPreflight } from './omega-promotion-ledger.js';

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

export function runNodeScript(scriptRelPath, timeoutMs) {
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

export function createNightwatchCrewTools({ crewMemory, targetRepo, cycle, runLiveRepair, adapters = {} }) {
  const pollSonar = adapters.pollLiveSonar || pollLiveSonar;
  const inspectRepo = adapters.inspectTargetRepo || inspectTargetRepo;
  const runScript = adapters.runNodeScript || runNodeScript;
  const runHotspot = adapters.runHotspotRadarScan || runHotspotRadarScan;
  const runRepoProfile = adapters.runTirionRepoProfile || runTirionRepoProfile;
  const runSecretsGate = adapters.runTirionSecretsGate || runTirionSecretsGate;
  const runFuzzGate = adapters.runInvariantFuzzGate || runInvariantFuzzGate;
  const runCanaryGate = adapters.runShadowCanaryGate || runShadowCanaryGate;
  const runPreflight = adapters.runPromotionPreflight || runPromotionPreflight;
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
      return {
        ...prev,
        role: 'sonar_scout',
        sonarLive,
        targetAudit,
        hotspotRadar,
        tirionRepoProfile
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
      return {
        ...prev,
        role: 'omega_memory_triage',
        triageDurationMs: Date.now() - started,
        memStats,
        promotionPreflight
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
      const liveRepair = runLiveRepair
        ? await runScript('scripts/run-live-multifile-shift.mjs', 180000)
        : { ok: true, status: 0, durationMs: 0, summary: 'scheduled-skip' };
      return {
        ...prev,
        role: 'tirion_fixer',
        liveRepairExecuted: Boolean(runLiveRepair),
        liveRepair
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
      return {
        ...prev,
        role: 'worktree_sonar_verifier',
        nightCrew,
        tirion,
        tirionSecrets,
        invariantFuzz,
        shadowCanary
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
    tools: [sonarScout, omegaMemoryTriage, tirionFixer, worktreeSonarVerifier, ollieReporter],
    byName: { sonarScout, omegaMemoryTriage, tirionFixer, worktreeSonarVerifier, ollieReporter }
  };
}
