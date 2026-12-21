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
