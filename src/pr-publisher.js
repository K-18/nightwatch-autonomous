import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { runGit } from './git-ops.js';
import { getLastWalEntry } from './wal.js';

/**
 * Checks if a branch or PR is already open/created for this task to avoid duplicates.
 * @param {string} repoPath
 * @param {string} branchName
 * @returns {boolean}
 */
export function isBranchOrPROpen(repoPath, branchName) {
  const res = runGit(['ls-remote', '--heads', 'origin', branchName], { cwd: repoPath });
  if (res.success && res.stdout.trim().length > 0) {
    return true;
  }
  return false;
}

/**
 * Publishes a verified worktree patch as an isolated fix branch and opens a GitHub PR or payload file.
 * @param {object} options
 * @returns {object} Publishing result.
 */
export async function publishPullRequest(options = {}) {
  const repoPath = resolve(options.repoPath || process.cwd());
  const taskId = options.taskId || `task-${Date.now()}`;
  const branchName = options.branchName || `nightwatch/fix-${taskId}`;
  const commitMessage = options.commitMessage || `fix(nightwatch): automated resolution for ${taskId}`;
  const rootCause = options.rootCause || 'SonarQube quality issue or failing test detected.';

  if (isBranchOrPROpen(repoPath, branchName)) {
    return {
      success: true,
      status: 'ALREADY_EXISTS',
      branchName,
      message: `Branch ${branchName} already exists on remote.`
    };
  }

  // Commit changes in branch or worktree
  const addRes = runGit(['add', '-A'], { cwd: repoPath });
  if (!addRes.success) {
    return { success: false, status: 'GIT_ADD_FAILED', error: addRes.stderr };
  }

  const commitRes = runGit(['commit', '-m', commitMessage], { cwd: repoPath });
  // If nothing to commit, might already be committed
  
  const pushRes = runGit(['push', '-u', 'origin', branchName], { cwd: repoPath });
  const walEntry = getLastWalEntry();
  const walHash = walEntry ? walEntry.entryHash : 'NO_WAL_ENTRY';

  const diffRes = runGit(['diff', 'HEAD~1', 'HEAD'], { cwd: repoPath });
  const diffSummary = diffRes.stdout ? diffRes.stdout.slice(0, 1000) : 'No diff summary available';

  const prPayload = {
    taskId,
    branchName,
    rootCause,
    diffSummary,
    walHash,
    createdAt: new Date().toISOString()
  };

  const reportsPrsDir = resolve(repoPath, 'reports/prs');
  mkdirSync(reportsPrsDir, { recursive: true });
  const payloadPath = join(reportsPrsDir, `${taskId}.json`);
  writeFileSync(payloadPath, JSON.stringify(prPayload, null, 2), 'utf8');

  let prUrl = null;
  const hasGhCli = (() => {
    try {
      execFileSync('gh', ['--version'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();

  if (hasGhCli && pushRes.success) {
    try {
      const prCreateRes = execFileSync('gh', [
        'pr', 'create',
        '--title', commitMessage,
        '--body', `### NightWatch Automated PR\n\n- **Root Cause**: ${rootCause}\n- **WAL Reference Hash**: \`${walHash}\`\n\n\`\`\`diff\n${diffSummary}\n\`\`\``,
        '--head', branchName
      ], { cwd: repoPath, encoding: 'utf8', timeout: 30_000 });
      prUrl = prCreateRes.trim();
    } catch (err) {
      // Offline or unauthenticated gh CLI fallback
      prUrl = `file://${payloadPath}`;
    }
  } else {
    prUrl = `file://${payloadPath}`;
  }

  return {
    success: true,
    status: 'PUBLISHED',
    branchName,
    pushSuccess: pushRes.success,
    prUrl,
    payloadPath
  };
}
