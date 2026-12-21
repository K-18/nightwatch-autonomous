import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SAFE_TEST_RE = /^test\/[A-Za-z0-9._-]+\.test\.mjs$/;

async function runSingleAttempt(repoRoot, testFile) {
  const start = Date.now();
  try {
    await execFileAsync(process.execPath, ['--test', testFile], {
      cwd: repoRoot,
      timeout: 15000,
      maxBuffer: 2 * 1024 * 1024
    });
    return { passed: true, durationMs: Date.now() - start };
  } catch {
    return { passed: false, durationMs: Date.now() - start };
  }
}

export async function huntFlakyTest(repoRoot, testFile, runs = 3) {
  const cleanFile = String(testFile || '').replaceAll('\\', '/').trim();
  if (!SAFE_TEST_RE.test(cleanFile)) {
    return { ok: false, error: 'testFile must match test/<name>.test.mjs' };
  }
  const fullPath = path.resolve(repoRoot, cleanFile);
  if (!fs.existsSync(fullPath)) {
    return { ok: false, error: `Test file not found: ${cleanFile}` };
  }

  const totalRuns = Math.max(2, Math.min(5, Number(runs) || 3));
  const results = [];
  for (let i = 0; i < totalRuns; i += 1) {
    results.push(await runSingleAttempt(repoRoot, cleanFile));
  }

  const passCount = results.filter((r) => r.passed).length;
  const failCount = totalRuns - passCount;
  const durations = results.map((r) => r.durationMs);
  const jitterMs = Math.max(...durations) - Math.min(...durations);
  const flaky = passCount > 0 && failCount > 0;

  return {
    ok: true,
    testFile: cleanFile,
    runs: totalRuns,
    passCount,
    failCount,
    flaky,
    status: flaky ? 'FLAKY_DETECTED' : (failCount === 0 ? 'STABLE_PASS' : 'CONSISTENT_FAIL'),
    jitterMs,
    durations,
    tirionBrief: flaky
      ? `Isolate non-deterministic failure in ${cleanFile} (${passCount}/${totalRuns} passed).`
      : `${cleanFile} is deterministic (${passCount}/${totalRuns} passed, jitter ${jitterMs}ms).`
  };
}