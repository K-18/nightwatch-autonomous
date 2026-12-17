import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

export const NULL_DEVICE = process.platform === 'win32' ? 'NUL' : '/dev/null';

export const BASE_GIT_ARGS = [
  '-c', `core.hooksPath=${NULL_DEVICE}`,
  '-c', 'core.fsmonitor=false'
];

/**
 * Resolves verified git absolute path for SonarQube rule S4036 compliance.
 * @returns {string}
 */
function getResolvedGitPath() {
  const isWin = process.platform === 'win32';
  const candidates = isWin
    ? [
        'C:\\Program Files\\Git\\cmd\\git.exe',
        'C:\\Program Files\\Git\\bin\\git.exe',
        'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
        'C:\\Program Files (x86)\\Git\\bin\\git.exe',
        process.env.SystemRoot ? `${process.env.SystemRoot}\\System32\\git.exe` : ''
      ]
    : ['/usr/bin/git', '/usr/local/bin/git', '/bin/git'];

  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      return candidate;
    }
  }
  return 'git';
}

/**
 * Runs a git command synchronously with zero hooks and no shell injection.
 * @param {string[]} args
 * @param {{ cwd?: string, env?: Record<string, string> }} [options]
 * @returns {{ success: boolean, stdout: string, stderr: string, exitCode: number }}
 */
export function runGit(args, options = {}) {
  const fullArgs = [...BASE_GIT_ARGS, ...args];
  const cwd = options.cwd ? resolve(options.cwd) : process.cwd();
  const gitPath = getResolvedGitPath();

  try {
    const stdout = execFileSync(gitPath, fullArgs, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd,
      env: { ...process.env, ...options.env },
      maxBuffer: 10 * 1024 * 1024
    });
    return { success: true, stdout, stderr: '', exitCode: 0 };
  } catch (err) {
    return {
      success: false,
      stdout: err.stdout ? String(err.stdout) : '',
      stderr: err.stderr ? String(err.stderr) : (err.message || ''),
      exitCode: err.status ?? 1
    };
  }
}

/**
 * Creates an ephemeral git worktree for isolated operations.
 * @param {string} repoPath
 * @param {string} branchName
 * @param {string} worktreePath
 * @returns {{ branchName: string, worktreePath: string }}
 */
export function createWorktree(repoPath, branchName, worktreePath) {
  const resolvedRepo = resolve(repoPath);
  const resolvedWorktree = resolve(worktreePath);

  const result = runGit(['worktree', 'add', '-B', branchName, resolvedWorktree, 'HEAD'], {
    cwd: resolvedRepo
  });

  if (!result.success) {
    throw new Error(`Failed to create worktree: ${result.stderr || result.stdout}`);
  }

  return { branchName, worktreePath: resolvedWorktree };
}

/**
 * Removes an ephemeral git worktree and cleans up disk references.
 * @param {string} repoPath
 * @param {string} worktreePath
 * @returns {boolean}
 */
function sleepSync(ms) {
  const buf = new SharedArrayBuffer(4);
  const view = new Int32Array(buf);
  Atomics.wait(view, 0, 0, ms);
}

function forceDeleteDirWin32(targetPath) {
  try {
    execFileSync('attrib', ['-r', '/s', '/d', `${targetPath}\\*.*`], { stdio: 'ignore' });
  } catch {
    // Ignore attrib failures on missing or special entries
  }
  execFileSync('cmd.exe', ['/d', '/s', '/c', `rmdir /s /q "${targetPath}"`], { stdio: 'ignore' });
}

export function removeWorktree(repoPath, worktreePath) {
  const resolvedRepo = resolve(repoPath);
  const resolvedWorktree = resolve(worktreePath);

  runGit(['worktree', 'remove', '--force', resolvedWorktree], { cwd: resolvedRepo });
  runGit(['worktree', 'prune'], { cwd: resolvedRepo });

  if (existsSync(resolvedWorktree)) {
    const maxAttempts = 6;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        rmSync(resolvedWorktree, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        break;
      } catch (err) {
        const retryable = err && (err.code === 'EPERM' || err.code === 'EBUSY');
        if (!retryable) {
          throw err;
        }
        if (process.platform === 'win32' && attempt >= 3) {
          try {
            forceDeleteDirWin32(resolvedWorktree);
            if (!existsSync(resolvedWorktree)) {
              break;
            }
          } catch {
            // Fall through to sleep and retry
          }
        }
        if (attempt === maxAttempts) {
          throw err;
        }
        sleepSync(150 * attempt);
      }
    }
    runGit(['worktree', 'prune'], { cwd: resolvedRepo });
  }

  return true;
}

/**
 * Prunes expired or detached git worktrees.
 * @param {string} repoPath
 * @returns {{ success: boolean, stdout: string, stderr: string, exitCode: number }}
 */
export function pruneWorktrees(repoPath) {
  const resolvedRepo = resolve(repoPath);
  return runGit(['worktree', 'prune'], { cwd: resolvedRepo });
}

/**
 * Performs a dry-run merge verification without altering the target branch or working tree.
 * @param {string} repoPath
 * @param {string} [targetBranch='main']
 * @param {string} [sourceBranch='HEAD']
 * @returns {{ canMerge: boolean, clean: boolean, treeHash: string|null, message: string, error?: string }}
 */
export function testNightlyIntegration(repoPath, targetBranch = 'main', sourceBranch = 'HEAD') {
  const resolvedRepo = resolve(repoPath);
  const result = runGit(['merge-tree', '--write-tree', targetBranch, sourceBranch], {
    cwd: resolvedRepo
  });

  if (result.success) {
    return {
      canMerge: true,
      clean: true,
      treeHash: result.stdout.trim(),
      message: 'Dry-run merge succeeded without conflicts'
    };
  }

  return {
    canMerge: false,
    clean: false,
    treeHash: null,
    message: 'Dry-run merge encountered conflicts or branch resolution error',
    error: result.stderr || result.stdout
  };
}
