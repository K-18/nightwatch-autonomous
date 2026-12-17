import { execFileSync } from 'node:child_process';

export const MAX_FLAKE_ATTEMPTS = 3;

export async function runFlakeDetector({ testId, runOnce, maxAttempts = MAX_FLAKE_ATTEMPTS }) {
  const attempts = Math.max(1, Number(maxAttempts) || MAX_FLAKE_ATTEMPTS);
  let passedCount = 0;
  let failedCount = 0;
  let lastError = null;

  for (let i = 1; i <= attempts; i += 1) {
    try {
      await runOnce(i);
      passedCount += 1;
    } catch (err) {
      failedCount += 1;
      lastError = err;
    }
  }

  if (failedCount === 0) {
    return { testId, status: 'PASSED', quarantined: false, passedCount, failedCount, attempts };
  }
  if (passedCount > 0) {
    return {
      testId,
      status: 'FLAKY_TEST',
      quarantined: true,
      passedCount,
      failedCount,
      attempts,
      reason: lastError?.message || 'Intermittent test failure detected across retries'
    };
  }
  return {
    testId,
    status: 'BROKEN_TEST',
    quarantined: false,
    passedCount,
    failedCount,
    attempts,
    reason: lastError?.message || 'Test failed on every attempt'
  };
}

export function runAutomatedGitBisect({
  repoDir = process.cwd(),
  badRef = 'HEAD',
  goodRef,
  testCommand,
  execFn = execFileSync
}) {
  if (!goodRef || !testCommand) {
    return {
      ok: false,
      culpritSha: null,
      reason: 'Both goodRef and testCommand are required for git bisect'
    };
  }

  const runGit = (args) => execFn('git', args, { cwd: repoDir, encoding: 'utf8' }).trim();

  try {
    runGit(['bisect', 'start']);
    runGit(['bisect', 'bad', badRef]);
    runGit(['bisect', 'good', goodRef]);
    const output = runGit(['bisect', 'run', ...testCommand.split(/\s+/).filter(Boolean)]);
    const match = output.match(/\b([0-9a-f]{7,40})\b is the first bad commit/i);
    return {
      ok: true,
      culpritSha: match ? match[1] : null,
      output
    };
  } catch (err) {
    return {
      ok: false,
      culpritSha: null,
      reason: err.message
    };
  } finally {
    try {
      runGit(['bisect', 'reset']);
    } catch {
      // Ignore cleanup errors when not in an active bisect
    }
  }
}
