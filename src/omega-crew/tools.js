import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tool } from '@future-agi/omega-core';

const OPEN_INPUT_SCHEMA = { type: 'object', additionalProperties: true };

function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  return candidates.find((b) => fs.existsSync(b)) || null;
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

function inspectTargetRepo(repoDir) {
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

export function createNightwatchCrewTools({ crewMemory, targetRepo, cycle, runLiveRepair }) {
  const shared = { sonarLive: null, targetAudit: null, memStats: null, liveRepair: null, nightCrew: null, tirion: null };

  const sonarScout = tool({
    name: 'sonar_scout',
    description: 'Agent 1 (Sonar Scout): Polls live SonarCloud Quality Gate and inspects target repository status.',
    inputSchema: OPEN_INPUT_SCHEMA,
    execute: async () => {
      shared.sonarLive = await pollLiveSonar();
      shared.targetAudit = inspectTargetRepo(targetRepo);
      return { role: 'sonar_scout', cycle, sonarLive: shared.sonarLive, targetAudit: shared.targetAudit };
    }
  });

  const omegaMemoryTriage = tool({
    name: 'omega_memory_triage',
    description: 'Agent 2 (Omega Memory Triage): Records and deduplicates shift signals via @future-agi/omega-memory.',
    inputSchema: OPEN_INPUT_SCHEMA,
    execute: async () => {
      const started = Date.now();
      const s = shared.sonarLive || { gate: 'UNKNOWN', openIssues: -1 };
      shared.memStats = await crewMemory.recordCycleSignals(cycle, [
        { category: 'sonar-gate', detail: s.gate + ':' + s.openIssues },
        { category: 'target-repo', detail: targetRepo + ':dirty=' + (shared.targetAudit?.dirtyFiles ?? 0) }
      ]);
      return { role: 'omega_memory_triage', cycle, durationMs: Date.now() - started, memStats: shared.memStats };
    }
  });

  const tirionFixer = tool({
    name: 'tirion_fixer',
    description: 'Agent 3 (Tirion Fixer): Runs headless Tirion CLI code synthesis inside isolated git worktrees.',
    inputSchema: OPEN_INPUT_SCHEMA,
    execute: async () => {
      shared.liveRepair = runLiveRepair
        ? runNodeScript('scripts/run-live-multifile-shift.mjs', 180000)
        : { ok: true, status: 0, durationMs: 0, summary: 'scheduled-skip' };
      return { role: 'tirion_fixer', cycle, executed: runLiveRepair, liveRepair: shared.liveRepair };
    }
  });

  const worktreeSonarVerifier = tool({
    name: 'worktree_sonar_verifier',
    description: 'Agent 4 (Worktree & Sonar Verifier): Enforces test-seal tamper blocking, diff-budget guardrails, and night-crew checks.',
    inputSchema: OPEN_INPUT_SCHEMA,
    execute: async () => {
      shared.nightCrew = runNodeScript('scripts/run-night-crew-tiers.mjs', 120000);
      shared.tirion = runNodeScript('scripts/verify-tirion-proof.mjs', 60000);
      return { role: 'worktree_sonar_verifier', cycle, nightCrew: shared.nightCrew, tirion: shared.tirion };
    }
  });

  const ollieReporter = tool({
    name: 'ollie_reporter',
    description: 'Agent 5 (Ollie Reporter): Seals verified cycle telemetry and hands off to Morning Handover.',
    inputSchema: OPEN_INPUT_SCHEMA,
    execute: async () => ({
      role: 'ollie_reporter',
      cycle,
      sealedAt: new Date().toISOString(),
      ok: Boolean(shared.sonarLive?.ok && shared.nightCrew?.ok && shared.tirion?.ok)
    })
  });

  return {
    tools: [sonarScout, omegaMemoryTriage, tirionFixer, worktreeSonarVerifier, ollieReporter],
    byName: { sonarScout, omegaMemoryTriage, tirionFixer, worktreeSonarVerifier, ollieReporter },
    shared
  };
}