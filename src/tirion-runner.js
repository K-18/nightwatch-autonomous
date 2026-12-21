import { generateStructuredPatch, applyStructuredEdits } from './llm-patch-engine.js';
import { runSafeBin, runSafeShell } from './safe-exec.js';
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createWorktree, removeWorktree, runGit } from './git-ops.js';
import { computeTestSeal, checkDiffBudget } from './security.js';
import { applyFix } from './fixer.js';
import { selectTargetedTests } from './targeted-test-runner.js';

const TIRION_ENV_EXACT = new Set([
  'PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'ComSpec',
  'WINDIR', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA',
  'APPDATA', 'HOME', 'PATHEXT', 'PROGRAMFILES', 'ProgramFiles',
  'PROGRAMDATA', 'ProgramData', 'OS', 'COMPUTERNAME', 'USERNAME',
  'HOMEDRIVE', 'HOMEPATH', 'NUMBER_OF_PROCESSORS', 'NODE_ENV',
  'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS', 'TIRION_HOME'
]);
const TIRION_ENV_PREFIXES = [
  'GEMINI_', 'GOOGLE_', 'OPENAI_', 'OPENROUTER_', 'GROQ_',
  'ANTHROPIC_', 'OLLAMA_', 'SONAR_', 'GITHUB_', 'NIGHTWATCH_', 'TIRION_CONFIG_'
];

function isAllowedTirionEnvKey(key) {
  if (TIRION_ENV_EXACT.has(key)) return true;
  if (key === 'TIRION_BUILD_PROVIDER_PROFILE' || key === 'TIRION_BUILD_BASE_MODEL') return false;
  return TIRION_ENV_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function sanitizeTirionChildEnv(baseEnv = process.env) {
  const clean = {};
  for (const [k, v] of Object.entries(baseEnv)) {
    if (v === undefined) continue;
    if (!isAllowedTirionEnvKey(k)) continue;
    const strVal = String(v);
    if (strVal.length > 8192) continue;
    clean[k] = strVal;
  }
  return clean;
}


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
function buildTirionWaterfallAttempts(taskDescription) {
  const primaryProfile = process.env.NIGHTWATCH_TIRION_PROVIDER || 'google-2';
  const primaryModel = process.env.NIGHTWATCH_TIRION_MODEL || process.env.TIRION_MODEL || 'gemini-3.5-flash-lite';
  const backupProfile = process.env.NIGHTWATCH_TIRION_BACKUP_PROVIDER || 'google';
  const backupModel = process.env.NIGHTWATCH_TIRION_BACKUP_MODEL || 'gemini-3.5-flash';
  const permMode = process.env.NIGHTWATCH_TIRION_PERMISSION_MODE || 'fail-on-ask';
  const baseFlags = ['--ephemeral', '--quiet', '--no-subagents', '--no-memory-auto-save', '--prompt-permission-mode', permMode, '--timeout', '12'];
  const attempts = [
    {
      label: primaryProfile + '/' + primaryModel,
      args: [...baseFlags, '--build-provider-profile', primaryProfile, '--build-base-model', primaryModel, '--prompt', taskDescription],
      timeout: 16_000
    },
    {
      label: backupProfile + '/' + backupModel,
      args: [...baseFlags, '--build-provider-profile', backupProfile, '--build-base-model', backupModel, '--prompt', taskDescription],
      timeout: 16_000
    }
  ];
  if (process.env.NIGHTWATCH_TIRION_INCLUDE_OLLAMA === '1') {
    const ollamaModel = process.env.NIGHTWATCH_TIRION_OLLAMA_MODEL || 'qwen2.5-coder:7b';
    attempts.push({
      label: 'ollama/' + ollamaModel,
      args: [...baseFlags, '--build-provider-profile', 'ollama', '--build-base-model', ollamaModel, '--prompt', taskDescription],
      timeout: 35_000
    });
  }
  return attempts;
}

export function parseTirionResultJson(rawText) {
  const text = String(rawText || '').trim();
  const start = text.indexOf('{');
  if (start === -1) {
    return { parsed: false, sessionId: null, outcomeStatus: 'unknown', inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };
  }
  try {
    const obj = JSON.parse(text.slice(start));
    const usage = obj?.usage || obj?.data?.usage || {};
    const inputTokens = Number(usage.input_tokens ?? usage.inputTokens ?? 0);
    const outputTokens = Number(usage.output_tokens ?? usage.outputTokens ?? 0);
    return {
      parsed: true,
      sessionId: obj?.session_id || obj?.sessionId || obj?.data?.session_id || null,
      outcomeStatus: String(obj?.outcome?.status || obj?.status || 'unknown'),
      inputTokens: Number.isFinite(inputTokens) ? inputTokens : 0,
      outputTokens: Number.isFinite(outputTokens) ? outputTokens : 0,
      estimatedCostUsd: Number(usage.cost_usd ?? usage.estimatedCostUsd ?? 0) || 0
    };
  } catch {
    return { parsed: false, sessionId: null, outcomeStatus: 'parse_error', inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };
  }
}

function invokeTirionAttemptOnce(attempt, worktreePath, childEnv) {
  const cmdPreview = 'tirion ' + attempt.args.slice(0, 8).join(' ');
  const approval = gradeTirionSpawnCommand(cmdPreview);
  if (!approval.allowed) {
    throw new Error(`OMEGA_SANDBOX_COMMAND_BLOCKED:${approval.decision}:${approval.commandSha256}`);
  }
  const res = runSafeBin('tirion', attempt.args, {
    cwd: worktreePath,
    encoding: 'utf8',
    timeout: attempt.timeout,
    env: childEnv
  });
  return { res, approval, resultMeta: parseTirionResultJson(res) };
}

function executeTirionWaterfall(taskDescription, worktreePath) {
  const skipInUnitTest = Boolean(process.env.NODE_TEST_CONTEXT) && process.env.NIGHTWATCH_LIVE_LLM_TESTS !== '1';
  if (process.env.NIGHTWATCH_SKIP_TIRION === '1' || skipInUnitTest) {
    return { ranSuccessfully: false, executionOutput: 'Tirion CLI skipped in deterministic test mode (set NIGHTWATCH_LIVE_LLM_TESTS=1 for live cloud LLM)', lastCliErr: null };
  }
  const attempts = buildTirionWaterfallAttempts(taskDescription);
  const childEnv = sanitizeTirionChildEnv(process.env);
  let lastCliErr = null;
  for (const attempt of attempts) {
    for (let retry = 0; retry < 2; retry += 1) {
      try {
        const out = invokeTirionAttemptOnce(attempt, worktreePath, childEnv);
        return { ranSuccessfully: true, executionOutput: out.res, lastCliErr: null, sessionLedger: out.resultMeta };
      } catch (cliErr) {
        lastCliErr = cliErr;
        if (cliErr?.status !== 75) break;
      }
    }
  }
  return { ranSuccessfully: false, executionOutput: '', lastCliErr };
}

function resolveProviderUsed(executionOutput, ranSuccessfully) {
  if (executionOutput.includes('local applyFix')) return 'local-fixer';
  if (executionOutput.includes('Tirion CLI not present')) return 'validation-only';
  if (!ranSuccessfully || executionOutput.includes('fallback triggered')) return 'tirion-fallback';
  return 'llm_live';
}

function matchesRunTirionTaskInWorktreeGuard1(ranSuccessfully, wf) {
  return Boolean(!ranSuccessfully && wf.lastCliErr);
}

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
  let ranSuccessfully = false;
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

      ranSuccessfully = false;
      if (hasTirionCli) {
        const wf = executeTirionWaterfall(taskDescription, worktreePath);
        ranSuccessfully = wf.ranSuccessfully;
        executionOutput = wf.executionOutput;
        if (matchesRunTirionTaskInWorktreeGuard1(ranSuccessfully, wf)) {
          const errOutput = (wf.lastCliErr.stdout || '') + '\n' + (wf.lastCliErr.stderr || '') + '\n' + (wf.lastCliErr.message || '');
          const isRecoverable = errOutput.includes('RESOURCE_EXHAUSTED') || (wf.lastCliErr.status !== undefined && wf.lastCliErr.status !== 0);
          if (isRecoverable && options.issue) {
            const fixResult = await applyFix(options.issue, worktreePath);
            executionOutput = 'Tirion CLI exited non-zero or RESOURCE_EXHAUSTED; fell back to local applyFix.\n' + fixResult.message;
            ranSuccessfully = fixResult.fixed;
          } else if (isRecoverable) {
            executionOutput = 'Tirion CLI exited non-zero or RESOURCE_EXHAUSTED; fallback triggered.';
            ranSuccessfully = false;
          } else {
            throw wf.lastCliErr;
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

  const providerUsed = resolveProviderUsed(executionOutput, ranSuccessfully);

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
