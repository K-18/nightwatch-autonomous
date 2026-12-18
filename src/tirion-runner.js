import { generateStructuredPatch, applyStructuredEdits } from './llm-patch-engine.js';
import { runSafeBin, runSafeShell } from './safe-exec.js';
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createWorktree, removeWorktree, runGit } from './git-ops.js';
import { computeTestSeal, checkDiffBudget } from './security.js';
import { applyFix } from './fixer.js';
import { selectTargetedTests } from './targeted-test-runner.js';

/**
 * Discovers test files in a workspace.
 * @param {string} repoPath
 * @returns {string[]}
 */
function findTestFilesInRepo(repoPath) {
  const dirs = [join(repoPath, 'test'), join(repoPath, 'sample-workspace', 'test')];
  const files = [];
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    try {
      for (const entry of readdirSync(d)) {
        if (entry.endsWith('.test.js') || entry.endsWith('.test.mjs')) {
          files.push(join(d, entry));
        }
      }
    } catch {
      // Ignore unreadable directories
    }
  }
  return files.sort((a, b) => a.localeCompare(b));
}

/**
 * Executes Tirion CLI or fallback agent task inside an isolated ephemeral worktree.
 * Enforces strict diff line/file budget and test-seal check (rejecting edits that delete or weaken tests).
 * @param {object} options
 * @returns {object} Execution result.
 */
export async function runTirionTaskInWorktree(options = {}) {
  const repoPath = resolve(options.repoPath || process.cwd());
  const taskDescription = options.taskDescription || 'Resolve issue';
  const allowedFiles = options.allowedFiles || ['src/', 'sample-workspace/'];
  const maxChangedLines = options.maxChangedLines || 50;

  const branchName = `nightwatch-fix-${Date.now()}`;
  const worktreePath = resolve(repoPath, `.nightwatch-worktrees/wt-${Date.now()}`);

  mkdirSync(resolve(repoPath, '.nightwatch-worktrees'), { recursive: true });

  let worktreeInfo;
  try {
    worktreeInfo = createWorktree(repoPath, branchName, worktreePath);
  } catch (err) {
    return {
      success: false,
      status: 'WORKTREE_CREATION_FAILED',
      error: err.message
    };
  }

  // Pre-task test seal capture if applicable
  const testFilesBefore = [];
  const sampleTestPath = join(worktreePath, 'sample-workspace', 'test', 'sample.test.js');
  const rootTestPath = join(worktreePath, 'test', 'tier1.test.js');
  if (existsSync(sampleTestPath)) testFilesBefore.push(sampleTestPath);
  if (existsSync(rootTestPath)) testFilesBefore.push(rootTestPath);

  const sealBefore = testFilesBefore.length > 0 ? computeTestSeal(testFilesBefore) : null;

  // Execute task (either via tirion CLI if available, or autonomous patch/fixer simulation)
  let executionSuccess = true;
  let executionOutput = '';
  try {
    // If an issue object was passed and it's a SonarQube issue, apply fix via applyFix if applicable
    if (options.issue && typeof applyFix === 'function') {
      const fixResult = await applyFix(options.issue, worktreePath);
      executionOutput = fixResult.message;
    } else {
      const hasTirionCli = (() => {
        try {
          runSafeBin('tirion', ['--version'], { stdio: 'ignore' });
          return true;
        } catch {
          return false;
        }
      })();

      let tirionArgs = ['--prompt', taskDescription];
      if (process.env.TIRION_MODEL) {
        tirionArgs.push('--build-base-model', process.env.TIRION_MODEL);
      }

      let ranSuccessfully = false;
      if (hasTirionCli) {
        const apiKeys = (process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || '')
          .split(',')
          .map(k => k.trim())
          .filter(Boolean);
        const attempts = apiKeys.length > 0 ? apiKeys : [null];
        let lastCliErr = null;

        for (let i = 0; i < attempts.length; i++) {
          const activeKey = attempts[i];
          const childEnv = activeKey
            ? { ...process.env, GEMINI_API_KEY: activeKey }
            : process.env;
          try {
            const res = runSafeBin('tirion', tirionArgs, {
              cwd: worktreePath,
              encoding: 'utf8',
              timeout: 60_000,
              env: childEnv
            });
            executionOutput = res;
            ranSuccessfully = true;
            lastCliErr = null;
            break;
          } catch (cliErr) {
            lastCliErr = cliErr;
            const errOutput = (cliErr.stdout || '') + '\n' + (cliErr.stderr || '') + '\n' + (cliErr.message || '');
            const isQuotaError = /RESOURCE_EXHAUSTED|429|quota|rate limit/i.test(errOutput);
            if (isQuotaError && i < attempts.length - 1) {
              console.warn(`[NightWatch] Tirion quota/rate limit on key #${i + 1}; rotating to key #${i + 2}...`);
              continue;
            }
            break;
          }
        }

        if (!ranSuccessfully && lastCliErr) {
          const errOutput = (lastCliErr.stdout || '') + '\n' + (lastCliErr.stderr || '') + '\n' + (lastCliErr.message || '');
          if (errOutput.includes('RESOURCE_EXHAUSTED') || (lastCliErr.status !== undefined && lastCliErr.status !== 0)) {
            if (options.issue) {
              const fixResult = await applyFix(options.issue, worktreePath);
              executionOutput = `Tirion CLI exited non-zero or RESOURCE_EXHAUSTED; fell back to local applyFix.\n` + fixResult.message;
              ranSuccessfully = fixResult.fixed;
            } else {
              executionOutput = `Tirion CLI exited non-zero or RESOURCE_EXHAUSTED; fallback triggered.`;
              ranSuccessfully = false;
            }
          } else {
            throw lastCliErr;
          }
        }
      } else {
        // Zero-dependency robust autonomous fix simulation / fallback
        if (options.issue) {
          const fixResult = await applyFix(options.issue, worktreePath);
          executionOutput = `Tirion CLI not present; executed local applyFix.\n` + fixResult.message;
          ranSuccessfully = fixResult.fixed;
        } else {
          executionOutput = 'Tirion CLI not present; executed automated workspace validation and diff guardrails.';
        }
      }
    }
  } catch (err) {
    executionSuccess = false;
    executionOutput = err.message || String(err);
  }

  // Check git diff budget
  const diffResult = runGit(['diff', 'HEAD'], { cwd: worktreePath });
  const diffText = diffResult.stdout || '';

  const budgetCheck = checkDiffBudget(diffText, allowedFiles, maxChangedLines);
  if (!budgetCheck.ok) {
    removeWorktree(repoPath, worktreePath);
    return {
      success: false,
      status: 'SCOPE_CREEP_REJECTED',
      reason: budgetCheck.reason,
      changedFiles: budgetCheck.changedFiles,
      unauthorizedFiles: budgetCheck.unauthorizedFiles
    };
  }

  // Verify test seal & check that no existing tests were deleted or weakened
  const testFilesAfter = [];
  if (existsSync(sampleTestPath)) testFilesAfter.push(sampleTestPath);
  if (existsSync(rootTestPath)) testFilesAfter.push(rootTestPath);

  let testSealVerified = !sealBefore;
  if (sealBefore) {
    try {
      if (testFilesAfter.length < testFilesBefore.length) {
        throw new Error('Test seal validation failed: test file count decreased.');
      }
      const sealAfter = computeTestSeal(testFilesAfter);
      const beforeHash = typeof sealBefore === 'string' ? sealBefore : JSON.stringify(sealBefore);
      const afterHash = typeof sealAfter === 'string' ? sealAfter : JSON.stringify(sealAfter);
      if (beforeHash !== afterHash) {
        throw new Error('Test seal validation failed: test file hash mismatch.');
      }
      testSealVerified = true;
    } catch (sealErr) {
      removeWorktree(repoPath, worktreePath);
      return {
        success: false,
        status: 'TEST_SEAL_TAMPERED',
        error: sealErr.message,
        testSealVerified: false
      };
    }
  }

  // Tier 2 & 3: Targeted blast-radius test verification + bounded self-healing repair loop
  let testsPass = true;
  let repairAttempts = 0;
  const maxRepairAttempts = Number.isInteger(options.maxRepairAttempts) ? options.maxRepairAttempts : 2;
  const targetedTests = selectTargetedTests(worktreePath, budgetCheck.changedFiles || []);
  const skipWorktreeTests =
    process.env.NIGHTWATCH_SKIP_WORKTREE_TEST === '1' ||
    repoPath.includes('.nightwatch-worktrees') ||
    (Boolean(process.env.NODE_TEST_CONTEXT) && options.runWorktreeTests !== true);

  const runVerificationPass = () => {
    const testEnv = { ...process.env, OLLAMA_NUM_CTX: process.env.OLLAMA_NUM_CTX || '4096' };
    delete testEnv.NODE_TEST_CONTEXT;
    testEnv.NIGHTWATCH_SKIP_WORKTREE_TEST = '1';
    if (targetedTests.length > 0) {
      return runSafeBin('node', ['--test', ...targetedTests], {
        cwd: worktreePath,
        env: testEnv,
        encoding: 'utf8',
        timeout: 30_000
      });
    }
    return runSafeShell('npm test', {
      cwd: worktreePath,
      env: testEnv,
      encoding: 'utf8',
      timeout: 30_000
    });
  };

  if (skipWorktreeTests) {
    executionOutput += '\nSkipped nested worktree test to prevent recursive worktree creation.';
  } else {
    for (let attempt = 0; attempt <= maxRepairAttempts; attempt++) {
      try {
        const testRun = runVerificationPass();
        testsPass = true;
        executionOutput += `\nTargeted test run passed (attempt ${attempt + 1}):\n` + testRun;
        break;
      } catch (testErr) {
        testsPass = false;
        const errOut = testErr.stderr || testErr.stdout || testErr.message || 'test_failed';
        executionOutput += `\nTargeted test run failed (attempt ${attempt + 1}):\n` + errOut;
        if (attempt < maxRepairAttempts && typeof options.onRepairAttempt === 'function') {
          repairAttempts += 1;
          await options.onRepairAttempt({ attempt: repairAttempts, errorOutput: errOut, worktreePath });
        } else {
          break;
        }
      }
    }
  }

  removeWorktree(repoPath, worktreePath);

  if (!testsPass) {
    return {
      success: false,
      status: 'TESTS_FAILED_AFTER_EDITS',
      output: executionOutput
    };
  }

  const providerUsed = executionOutput.includes('local applyFix')
    ? 'local-fixer'
    : executionOutput.includes('Tirion CLI not present')
      ? 'validation-only'
      : 'llm_live';

  return {
    success: true,
    status: 'ACCEPTED',
    branchName,
    providerUsed,
    testSealVerified,
    repairAttempts,
    targetedTestsRun: targetedTests,
    diffStats: {
      changedFiles: budgetCheck.changedFiles || [],
      ok: Boolean(budgetCheck.ok)
    },
    output: executionOutput
  };
}

export async function runWorktreeLlmRepair({ targetFile, fileContent, issueSummary, previousError = '' }) {
  const generated = await generateStructuredPatch({
    targetFile,
    fileContent,
    issueSummary,
    previousError,
  });
  const applied = applyStructuredEdits(targetFile, generated.patch.edits);
  return {
    providerUsed: generated.providerUsed,
    modelUsed: generated.modelUsed,
    latencyMs: generated.latencyMs,
    appliedCount: applied.appliedCount,
    explanation: generated.patch.explanation || '',
  };
}