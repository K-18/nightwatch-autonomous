import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyAnchorReplacement } from './llm-patch-engine.js';

function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  const found = candidates.find((bin) => fs.existsSync(bin));
  if (!found) throw new Error('Fixed git binary not found in standard system directories');
  return found;
}

function runGit(cwd, args) {
  return execFileSync(resolveGitBin(), args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function alreadyContainsReplacement(content, replacement) {
  const normContent = content.replaceAll('\r\n', '\n');
  const normReplace = String(replacement ?? '').replaceAll('\r\n', '\n').trim();
  return normReplace.length > 0 && normContent.includes(normReplace);
}

function applyWorktreeEdit(worktreeDir, edit, touchedSet) {
  const targetPath = path.resolve(worktreeDir, edit.file);
  if (!targetPath.startsWith(path.resolve(worktreeDir))) {
    throw new Error(`Path escape blocked: ${edit.file}`);
  }
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Target file not found: ${edit.file}`);
  }

  const before = fs.readFileSync(targetPath, 'utf8');
  const anchor = edit.find ?? edit.search ?? '';
  const replace = edit.replace ?? '';
  const result = applyAnchorReplacement(before, anchor, replace);

  if (result.matched) {
    fs.writeFileSync(targetPath, result.updated, 'utf8');
    touchedSet.add(edit.file);
    return;
  }
  if (alreadyContainsReplacement(before, replace) || touchedSet.has(edit.file)) {
    return;
  }
  throw new Error(`Patch anchor not found in ${edit.file}`);
}

/**
 * Applies coordinated multi-file edits atomically inside an isolated git worktree.
 * Never mutates the developer's dirty working tree; commits to a fix branch only if tests pass.
 */
export function applyMultiFilePatch({
  repoDir,
  branchName = `nightwatch/fix-${Date.now()}`,
  commitMessage = 'fix(nightwatch): autonomous multi-file repair',
  edits = [],
  testCmd = 'npm test'
} = {}) {
  if (!repoDir || !Array.isArray(edits) || edits.length === 0) {
    return { ok: false, status: 'INVALID_INPUT', error: 'repoDir and non-empty edits[] are required' };
  }

  const worktreeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-wt-'));
  let worktreeCreated = false;

  try {
    // 1. Create isolated clean worktree from HEAD (bypasses dirty-tree skips safely)
    runGit(repoDir, ['worktree', 'add', '-b', branchName, worktreeDir, 'HEAD']);
    worktreeCreated = true;

    // 2. Validate & apply all file edits atomically (3-level anchor + multi-turn overlap guard)
    const touchedSet = new Set();
    for (const edit of edits) {
      applyWorktreeEdit(worktreeDir, edit, touchedSet);
    }
    const touchedFiles = [...touchedSet].sort((a, b) => a.localeCompare(b));

    // 3. Run real test gate inside the isolated worktree
    const testRes = spawnSync(testCmd, {
      cwd: worktreeDir,
      shell: true,
      encoding: 'utf8',
      timeout: 60000
    });

    if (testRes.status !== 0) {
      return {
        ok: false,
        status: 'REVERTED_TEST_FAIL',
        branchName,
        touchedFiles,
        testOutput: (testRes.stdout || '') + '\n' + (testRes.stderr || '')
      };
    }

    // 4. Commit verified multi-file fix on the fix branch
    runGit(worktreeDir, ['add', ...touchedFiles]);
    runGit(worktreeDir, ['commit', '-m', commitMessage]);
    const commitSha = runGit(worktreeDir, ['rev-parse', '--short', 'HEAD']);
    const diffStat = runGit(worktreeDir, ['show', '--stat', '--format=', 'HEAD']);

    return {
      ok: true,
      status: 'COMMITTED_VERIFIED',
      branchName,
      commitSha,
      filesChanged: touchedFiles.length,
      touchedFiles,
      diffStat
    };
  } catch (err) {
    return {
      ok: false,
      status: 'ABORTED_ATOMIC_ROLLBACK',
      branchName,
      error: err.message
    };
  } finally {
    if (worktreeCreated) {
      try {
        runGit(repoDir, ['worktree', 'remove', '--force', worktreeDir]);
      } catch {
        fs.rmSync(worktreeDir, { recursive: true, force: true });
      }
    } else {
      fs.rmSync(worktreeDir, { recursive: true, force: true });
    }
  }
}