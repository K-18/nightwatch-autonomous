import { existsSync, mkdirSync, accessSync, constants } from 'node:fs';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Checks if a directory is writable.
 * @param {string} dirPath
 * @returns {boolean}
 */
function isWritableDir(dirPath) {
  try {
    if (!existsSync(dirPath)) {
      mkdirSync(dirPath, { recursive: true });
    }
    accessSync(dirPath, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Checks if a CLI command is available in PATH.
 * @param {string} cmd
 * @returns {boolean}
 */
function isCommandAvailable(cmd) {
  try {
    const isWin = process.platform === 'win32';
    const checkCmd = isWin ? 'where' : 'which';
    execFileSync(checkCmd, [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs the pre-flight doctor checks.
 * @returns {boolean} True if all critical checks pass.
 */
export function runDoctor() {
  let hasError = false;

  console.log('Running NightWatch Pre-Flight Doctor...\n');

  // 1. Node Version (>= 20)
  const nodeVersion = process.versions.node;
  const majorVersion = Number(nodeVersion.split('.')[0]);
  if (majorVersion >= 20) {
    console.log(`[PASS] Node.js version >= 20 (${nodeVersion})`);
  } else {
    console.error(`[FAIL] Node.js version >= 20 required, found ${nodeVersion}`);
    hasError = true;
  }

  // 2. Git Availability
  if (isCommandAvailable('git')) {
    console.log('[PASS] Git is available');
  } else {
    console.error('[FAIL] Git is required but not found in PATH');
    hasError = true;
  }

  // 3. Tirion CLI presence (optional or info)
  if (isCommandAvailable('tirion')) {
    console.log('[PASS] Tirion CLI is available');
  } else {
    console.log('[INFO] Tirion CLI not found in PATH (optional for local standalone operation)');
  }

  // 4. Writable State & Worktree Directories
  const stateDir = resolve('.nightwatch-state');
  const worktreeDir = resolve('.nightwatch-worktrees');

  if (isWritableDir(stateDir)) {
    console.log(`[PASS] State directory is writable: ${stateDir}`);
  } else {
    console.error(`[FAIL] State directory is not writable: ${stateDir}`);
    hasError = true;
  }

  if (isWritableDir(worktreeDir)) {
    console.log(`[PASS] Worktree directory is writable: ${worktreeDir}`);
  } else {
    console.error(`[FAIL] Worktree directory is not writable: ${worktreeDir}`);
    hasError = true;
  }

  // 5. Optional SonarQube & Gemini env vars with zero-config fallback messaging
  const geminiKey = process.env.GEMINI_API_KEY;
  const sonarToken = process.env.SONAR_TOKEN;

  if (geminiKey && geminiKey !== 'your_gemini_api_key_here') {
    console.log('[PASS] GEMINI_API_KEY configured');
  } else {
    console.log('[INFO] GEMINI_API_KEY not configured (AI enhancements will be skipped or mocked)');
  }

  if (sonarToken && sonarToken !== 'your_sonar_token_here') {
    console.log('[PASS] SONAR_TOKEN configured');
  } else {
    console.log('[INFO] SONAR_TOKEN not configured (SonarQube reporting will operate in dry-run mode)');
  }

  console.log('');
  if (hasError) {
    console.error('Doctor pre-flight checks FAILED.');
    return false;
  } else {
    console.log('Doctor pre-flight checks PASSED successfully.');
    return true;
  }
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectRun || process.argv[1]?.endsWith('doctor.js')) {
  const success = runDoctor();
  process.exit(success ? 0 : 1);
}
