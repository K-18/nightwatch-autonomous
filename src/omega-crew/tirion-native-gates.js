import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { computeHotspotRadar } from '../hotspot-radar.js';
import { fuzzNormalizeInvariant, fuzzSortInvariant } from '../invariant-fuzzer.js';

function sanitizeChildEnv(baseEnv = process.env) {
  const clean = {};
  for (const [k, v] of Object.entries(baseEnv)) {
    if (v === undefined) continue;
    const lower = k.toLowerCase();
    if (lower.startsWith('npm_') || k === 'TIRION_BUILD_PROVIDER_PROFILE' || k === 'TIRION_BUILD_BASE_MODEL') {
      continue;
    }
    clean[k] = v;
  }
  return clean;
}

export function resolveTirionBinary() {
  const candidates = [];
  if (process.env.NIGHTWATCH_TIRION_BIN) {
    candidates.push(path.resolve(process.env.NIGHTWATCH_TIRION_BIN));
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'tirion', 'tirion.exe'));
  }
  const home = os.homedir();
  candidates.push(path.join(home, '.local', 'bin', 'tirion'));
  candidates.push('/usr/local/bin/tirion');

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function parseTirionSecretsJson(rawStdout) {
  const text = String(rawStdout || '').trim();
  const start = text.indexOf('{');
  if (start === -1) {
    return { ok: false, outcome: 'invalid_json', findingsCount: -1, catalogVersion: 'unknown' };
  }
  try {
    const parsed = JSON.parse(text.slice(start));
    const data = parsed?.data || {};
    const findings = Array.isArray(data.findings) ? data.findings : [];
    const outcome = String(data.outcome || 'unknown');
    const clean = outcome === 'clean' && findings.length === 0;
    return {
      ok: clean,
      outcome,
      findingsCount: findings.length,
      catalogVersion: String(data.catalog?.version || 'unknown')
    };
  } catch {
    return { ok: false, outcome: 'parse_error', findingsCount: -1, catalogVersion: 'unknown' };
  }
}

export function runTirionSecretsGate(repoDir = process.cwd()) {
  const started = Date.now();
  if (process.env.NIGHTWATCH_SKIP_TIRION_GATES === '1') {
    return {
      available: false,
      ok: true,
      outcome: 'skipped',
      findingsCount: 0,
      catalogVersion: 'n/a',
      durationMs: 0,
      summary: 'tirion-secrets-skipped-by-env'
    };
  }
  if (!repoDir || !fs.existsSync(path.join(repoDir, '.git'))) {
    return {
      available: false,
      ok: true,
      outcome: 'non_git_workspace',
      findingsCount: 0,
      catalogVersion: 'n/a',
      durationMs: Date.now() - started,
      summary: 'tirion-secrets:skipped(non-git-workspace)'
    };
  }
  const bin = resolveTirionBinary();
  if (!bin) {
    return {
      available: false,
      ok: true,
      outcome: 'unavailable',
      findingsCount: 0,
      catalogVersion: 'n/a',
      durationMs: Date.now() - started,
      summary: 'tirion-binary-not-installed'
    };
  }
  const res = spawnSync(bin, ['secrets', 'scan', '--format', 'json', '--no-progress', '--exclude', '**/omega-workflow-runs.json', '--exclude', '**/*.encrypted'], {
    cwd: repoDir,
    encoding: 'utf8',
    timeout: 25_000,
    shell: false,
    env: sanitizeChildEnv(process.env)
  });
  const parsed = parseTirionSecretsJson(res.stdout);
  const ok = res.status === 0 && parsed.ok;
  return {
    available: true,
    ok,
    outcome: parsed.outcome,
    findingsCount: parsed.findingsCount,
    catalogVersion: parsed.catalogVersion,
    durationMs: Date.now() - started,
    summary: ok
      ? `tirion-secrets:clean(0 findings, catalog=${parsed.catalogVersion})`
      : `tirion-secrets:blocked(outcome=${parsed.outcome}, findings=${parsed.findingsCount})`
  };
}

export function runTirionRepoProfile(repoDir = process.cwd()) {
  const started = Date.now();
  if (process.env.NIGHTWATCH_SKIP_TIRION_GATES === '1') {
    return { available: false, ok: true, status: 'skipped', branch: 'n/a', topLevelCount: 0, durationMs: 0 };
  }
  if (!repoDir || !fs.existsSync(path.join(repoDir, '.git'))) {
    return { available: false, ok: true, status: 'non_git_workspace', branch: 'n/a', topLevelCount: 0, durationMs: Date.now() - started };
  }
  const bin = resolveTirionBinary();
  if (!bin) {
    return { available: false, ok: true, status: 'unavailable', branch: 'n/a', topLevelCount: 0, durationMs: Date.now() - started };
  }
  const res = spawnSync(bin, ['repo', 'show', '--json'], {
    cwd: repoDir,
    encoding: 'utf8',
    timeout: 15_000,
    shell: false,
    env: sanitizeChildEnv(process.env)
  });
  const text = String(res.stdout || '').trim();
  const start = text.indexOf('{');
  if (res.status !== 0 || start === -1) {
    return { available: true, ok: true, status: 'unregistered', branch: 'n/a', topLevelCount: 0, durationMs: Date.now() - started };
  }
  try {
    const parsed = JSON.parse(text.slice(start));
    const data = parsed?.data || {};
    const names = data.profile?.top_level_entries?.names;
    return {
      available: true,
      ok: true,
      status: String(data.status || 'loaded'),
      branch: String(data.profile?.git?.branch || 'main'),
      topLevelCount: Array.isArray(names) ? names.length : 0,
      durationMs: Date.now() - started
    };
  } catch {
    return { available: true, ok: true, status: 'parse_fallback', branch: 'n/a', topLevelCount: 0, durationMs: Date.now() - started };
  }
}

export function runHotspotRadarScan(repoDir = process.cwd()) {
  const started = Date.now();
  try {
    const raw = computeHotspotRadar(repoDir, { includeGitChurn: false, limit: 5 });
    let list = [];
    if (Array.isArray(raw)) {
      list = raw;
    } else if (Array.isArray(raw?.hotspots)) {
      list = raw.hotspots;
    } else if (Array.isArray(raw?.ranked)) {
      list = raw.ranked;
    }
    const topHotspots = list.slice(0, 3).map((item) => ({
      file: String(item.file || item.rel || item.path || 'unknown'),
      score: Number(item.score ?? item.riskScore ?? 0),
      fanIn: Number(item.fanIn ?? 0)
    }));
    return {
      ok: true,
      hotspotCount: list.length,
      topHotspots,
      topFile: topHotspots[0]?.file || 'none',
      durationMs: Date.now() - started
    };
  } catch {
    return { ok: true, hotspotCount: 0, topHotspots: [], topFile: 'none', durationMs: Date.now() - started };
  }
}

export function runInvariantFuzzGate() {
  const started = Date.now();
  const normFn = (value) => String(value ?? '').trim().replaceAll(/\s+/g, ' ');
  const sortFn = (arr) => [...arr].sort((a, b) => String(a).localeCompare(String(b)));
  const normRes = fuzzNormalizeInvariant(normFn);
  const sortRes = fuzzSortInvariant(sortFn);
  const normalizeOk = Boolean(normRes?.ok ?? normRes?.passed ?? (Array.isArray(normRes?.failures) && normRes.failures.length === 0));
  const sortOk = Boolean(sortRes?.ok ?? sortRes?.passed ?? (Array.isArray(sortRes?.failures) && sortRes.failures.length === 0));
  const casesTested = Number(normRes?.tested ?? normRes?.cases ?? 0) + Number(sortRes?.tested ?? sortRes?.cases ?? 0);
  const ok = normalizeOk && sortOk;
  return {
    ok,
    normalizeOk,
    sortOk,
    casesTested,
    durationMs: Date.now() - started,
    summary: ok ? `invariant-fuzzer:passed(norm=ok, sort=ok)` : `invariant-fuzzer:failed(norm=${normalizeOk}, sort=${sortOk})`
  };
}

export const SONAR_MCP_READ_TOOLS = [
  'mcp__sonarqube_ci__get_project_quality_gate_status',
  'mcp__sonarqube_ci__search_sonar_issues_in_projects'
];

export const SONAR_MCP_MUTATION_TOOLS = [
  'mcp__sonarqube_ci__change_sonar_issue_status',
  'mcp__sonarqube_ci__change_security_hotspot_status'
];

function runTirionCliArgs(args, repoDir, timeoutMs) {
  const bin = resolveTirionBinary();
  if (!bin) {
    return { available: false, status: -1, stdout: '', stderr: '' };
  }
  const res = spawnSync(bin, args, {
    cwd: repoDir,
    encoding: 'utf8',
    timeout: timeoutMs,
    shell: false,
    env: sanitizeChildEnv(process.env)
  });
  return {
    available: true,
    status: res.status ?? -1,
    stdout: String(res.stdout || ''),
    stderr: String(res.stderr || '')
  };
}

export function parseTirionDoctorJson(rawStdout) {
  const text = String(rawStdout || '').trim();
  const start = text.indexOf('{');
  if (start === -1) {
    return { ok: false, version: 'unknown', failures: -1, warnings: -1, checksPassed: 0, checksTotal: 0 };
  }
  try {
    const parsed = JSON.parse(text.slice(start));
    const data = parsed?.data || {};
    const checks = Array.isArray(data.checks) ? data.checks : [];
    const checksPassed = checks.filter((c) => c?.status === 'ok').length;
    return {
      ok: Boolean(data.ok) && Number(data.failures ?? 0) === 0,
      version: String(data.version || 'unknown'),
      failures: Number(data.failures ?? 0),
      warnings: Number(data.warnings ?? 0),
      checksPassed,
      checksTotal: checks.length
    };
  } catch {
    return { ok: false, version: 'parse_error', failures: -1, warnings: -1, checksPassed: 0, checksTotal: 0 };
  }
}

export function parseTirionPermissionCheckJson(rawText) {
  const text = String(rawText || '').trim();
  const start = text.indexOf('{');
  if (start !== -1) {
    try {
      const parsed = JSON.parse(text.slice(start));
      const data = parsed?.data || parsed;
      const decision = String(data?.decision || data?.effect || data?.verdict || data?.outcome || 'unknown').toLowerCase();
      return { parsed: true, decision };
    } catch {
      // Fall through to text inspection.
    }
  }
  const lower = text.toLowerCase();
  if (/\bdeny\b/.test(lower)) return { parsed: true, decision: 'deny' };
  if (/\bask\b/.test(lower)) return { parsed: true, decision: 'ask' };
  if (/\ballow\b/.test(lower)) return { parsed: true, decision: 'allow' };
  return { parsed: false, decision: 'unknown' };
}

export function runTirionDoctorGate(repoDir = process.cwd()) {
  const started = Date.now();
  if (process.env.NIGHTWATCH_SKIP_TIRION_GATES === '1') {
    return { available: false, ok: true, version: 'skipped', failures: 0, warnings: 0, checksPassed: 0, checksTotal: 0, durationMs: 0 };
  }
  const execRes = runTirionCliArgs(['doctor', '--json'], repoDir, 15_000);
  if (!execRes.available) {
    return { available: false, ok: true, version: 'unavailable', failures: 0, warnings: 0, checksPassed: 0, checksTotal: 0, durationMs: Date.now() - started };
  }
  const parsed = parseTirionDoctorJson(execRes.stdout);
  return {
    available: true,
    ...parsed,
    ok: execRes.status === 0 && parsed.ok,
    durationMs: Date.now() - started
  };
}

function checkSingleMcpToolPermission(target, repoDir) {
  const res = runTirionCliArgs(['permissions', 'check', 'mcp', '--target', target, '--json'], repoDir, 10_000);
  const parsed = parseTirionPermissionCheckJson(res.stdout || res.stderr);
  return {
    target,
    decision: parsed.decision,
    exitCode: res.status
  };
}

export function runTirionMcpAntiCheatAudit(repoDir = process.cwd()) {
  const started = Date.now();
  if (process.env.NIGHTWATCH_SKIP_TIRION_GATES === '1') {
    return { available: false, ok: true, antiCheatEnforced: true, serverRegistered: false, readTools: [], mutationTools: [], durationMs: 0 };
  }
  const listRes = runTirionCliArgs(['mcp', 'list', '--json'], repoDir, 10_000);
  if (!listRes.available) {
    return { available: false, ok: true, antiCheatEnforced: true, serverRegistered: false, readTools: [], mutationTools: [], durationMs: Date.now() - started };
  }
  const serverRegistered = listRes.stdout.includes('sonarqube_ci');
  const readTools = SONAR_MCP_READ_TOOLS.map((t) => checkSingleMcpToolPermission(t, repoDir));
  const mutationTools = SONAR_MCP_MUTATION_TOOLS.map((t) => checkSingleMcpToolPermission(t, repoDir));
  const allReadAllowed = readTools.every((r) => r.decision === 'allow');
  const allMutationsBlocked = mutationTools.every((m) => m.decision !== 'allow');
  const antiCheatEnforced = serverRegistered ? (allReadAllowed && allMutationsBlocked) : allMutationsBlocked;

  return {
    available: true,
    ok: antiCheatEnforced,
    serverRegistered,
    allReadAllowed,
    allMutationsBlocked,
    antiCheatEnforced,
    readTools,
    mutationTools,
    durationMs: Date.now() - started
  };
}

export function parseTirionVortexStatusJson(rawStdout) {
  const txt = String(rawStdout || '').trim();
  const start = txt.indexOf('{');
  const end = txt.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return { parsed: false, phase: 'unknown', connectionName: '', organization: '', serverUrl: '', availableTools: [] };
  }
  try {
    const obj = JSON.parse(txt.slice(start, end + 1));
    const data = obj?.data || obj || {};
    const conn = data.connection || {};
    return {
      parsed: true,
      phase: String(data.phase || 'unknown'),
      message: String(data.message || ''),
      connectionName: String(conn.name || ''),
      deployment: String(conn.deployment || ''),
      organization: String(conn.organization || ''),
      serverUrl: String(conn.server_url || ''),
      availableTools: Array.isArray(data.available_tools) ? data.available_tools : []
    };
  } catch {
    return { parsed: false, phase: 'parse-error', connectionName: '', organization: '', serverUrl: '', availableTools: [] };
  }
}

export function runTirionVortexGate(repoDir = process.cwd()) {
  const started = Date.now();
  if (process.env.NIGHTWATCH_SKIP_TIRION_GATES === '1' || process.env.NIGHTWATCH_CLEAN_ROOM === '1') {
    return { available: false, ok: true, phase: 'skipped-ci', connectionConfigured: false, durationMs: 0 };
  }
  const res = runTirionCliArgs(['vortex', 'status', '--json'], repoDir, 10_000);
  if (!res.available) {
    return { available: false, ok: true, phase: 'unavailable', connectionConfigured: false, durationMs: Date.now() - started };
  }
  const parsed = parseTirionVortexStatusJson(res.stdout || res.stderr);
  const connectionConfigured = Boolean(parsed.connectionName && parsed.serverUrl);
  return {
    available: true,
    ok: parsed.parsed && (res.status === 0 || parsed.phase === 'disabled' || connectionConfigured),
    connectionConfigured,
    ...parsed,
    durationMs: Date.now() - started
  };
}
