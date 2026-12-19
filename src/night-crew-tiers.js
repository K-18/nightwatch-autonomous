import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Tier 1: Flaky Test Hunter
 * Runs a real Node test target N times and classifies flaky vs deterministic outcomes.
 */
export function runFlakyTestHunter({
  targetDir = process.cwd(),
  testFiles = ['test/resume-handover.test.js'],
  runs = 2
} = {}) {
  const iterations = Math.max(1, Math.min(5, Number(runs) || 2));
  const results = [];

  for (const relFile of testFiles) {
    const absFile = path.resolve(targetDir, relFile);
    if (!fs.existsSync(absFile)) {
      results.push({ file: relFile, status: 'MISSING', passes: 0, fails: 0, flaky: false });
      continue;
    }

    let passes = 0;
    let fails = 0;
    for (let i = 0; i < iterations; i += 1) {
      const res = spawnSync(process.execPath, ['--test', absFile], {
        cwd: targetDir,
        encoding: 'utf8',
        timeout: 60000
      });
      if (res.status === 0) passes += 1;
      else fails += 1;
    }

    const flaky = passes > 0 && fails > 0;
    const status = flaky ? 'FLAKY' : fails > 0 ? 'FAILING' : 'STABLE';
    results.push({ file: relFile, status, passes, fails, flaky });
  }

  return {
    tier: 1,
    name: 'Flaky Test Hunter',
    iterations,
    flakyCount: results.filter((r) => r.flaky).length,
    failingCount: results.filter((r) => r.status === 'FAILING').length,
    results
  };
}

/**
 * Tier 2: Dependency Night Watch
 * Runs live `npm audit --json` and `npm outdated --json` and classifies safe updates.
 */
export function runDependencyWatch({ targetDir = process.cwd() } = {}) {
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  const auditRes = spawnSync(npmCmd, ['audit', '--json'], {
    cwd: targetDir,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 30000
  });

  let vulnerabilities = 0;
  let criticalOrHigh = 0;
  try {
    const parsed = JSON.parse(auditRes.stdout || '{}');
    const meta = parsed.metadata?.vulnerabilities || {};
    vulnerabilities = Number(meta.total || 0);
    criticalOrHigh = Number(meta.high || 0) + Number(meta.critical || 0);
  } catch {
    // Offline or no lockfile — report cleanly without crashing
  }

  const outdatedRes = spawnSync(npmCmd, ['outdated', '--json'], {
    cwd: targetDir,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 30000
  });

  const safeUpdates = [];
  const majorUpdates = [];
  try {
    const parsed = JSON.parse(outdatedRes.stdout || '{}');
    for (const [pkg, info] of Object.entries(parsed)) {
      const currentMajor = String(info.current || '').split('.')[0];
      const wantedMajor = String(info.wanted || '').split('.')[0];
      const item = { pkg, current: info.current, wanted: info.wanted, latest: info.latest };
      if (currentMajor && wantedMajor && currentMajor === wantedMajor) safeUpdates.push(item);
      else majorUpdates.push(item);
    }
  } catch {
    // No outdated packages or offline
  }

  return {
    tier: 2,
    name: 'Dependency Night Watch',
    vulnerabilities,
    criticalOrHigh,
    safeUpdatesCount: safeUpdates.length,
    majorUpdatesCount: majorUpdates.length,
    safeUpdates,
    majorUpdates
  };
}

/**
 * Tier 3: Docs Drift Fixer
 * Compares live CLI flags (src/nightshift-cli.js) and API routes (src/dashboard.js) against README.md.
 */
export function runDocsDriftCheck({ targetDir = process.cwd() } = {}) {
  const readmePath = path.join(targetDir, 'README.md');
  const cliPath = path.join(targetDir, 'src', 'nightshift-cli.js');
  const dashPath = path.join(targetDir, 'src', 'dashboard.js');

  const readme = fs.existsSync(readmePath) ? fs.readFileSync(readmePath, 'utf8') : '';
  const cli = fs.existsSync(cliPath) ? fs.readFileSync(cliPath, 'utf8') : '';
  const dash = fs.existsSync(dashPath) ? fs.readFileSync(dashPath, 'utf8') : '';

  const cliFlags = [...new Set([...cli.matchAll(/['"](--[a-z][a-z0-9-]+)['"]/g)].map((m) => m[1]))].sort();
  const apiRoutes = [...new Set([...dash.matchAll(/['"](\/api\/[a-zA-Z0-9/_-]+)['"]/g)].map((m) => m[1]))].sort();

  const undocumentedFlags = cliFlags.filter((f) => !readme.includes(f));
  const undocumentedRoutes = apiRoutes.filter((r) => !readme.includes(r));

  return {
    tier: 3,
    name: 'Docs Drift Fixer',
    totalFlags: cliFlags.length,
    totalRoutes: apiRoutes.length,
    undocumentedFlags,
    undocumentedRoutes,
    driftDetected: undocumentedFlags.length > 0 || undocumentedRoutes.length > 0
  };
}

export function runAllNightCrewTiers({ targetDir = process.cwd(), flakyRuns = 2 } = {}) {
  const tier1 = runFlakyTestHunter({ targetDir, runs: flakyRuns });
  const tier2 = runDependencyWatch({ targetDir });
  const tier3 = runDocsDriftCheck({ targetDir });
  return {
    generatedAt: new Date().toISOString(),
    tiers: [tier1, tier2, tier3]
  };
}