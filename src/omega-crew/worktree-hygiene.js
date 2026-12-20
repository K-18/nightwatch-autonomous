import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Git\\cmd\\git.exe',
        'C:\\Program Files\\Git\\bin\\git.exe',
        'C:\\Program Files (x86)\\Git\\cmd\\git.exe'
      ]
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  return candidates.find((bin) => fs.existsSync(bin)) || null;
}

function parseWorktreePorcelain(raw) {
  const blocks = String(raw || '').trim().split(/\n\n+/).filter(Boolean);
  return blocks.map((block) => {
    const lines = block.split('\n').map((l) => l.trim());
    const entry = { path: null, branch: null, prunable: false, bare: false };
    for (const line of lines) {
      if (line.startsWith('worktree ')) entry.path = line.slice(9).trim();
      else if (line.startsWith('branch ')) entry.branch = line.slice(7).trim();
      else if (line.startsWith('prunable')) entry.prunable = true;
      else if (line === 'bare') entry.bare = true;
    }
    return entry;
  }).filter((e) => Boolean(e.path));
}

export function inspectWorktrees(repoDir = process.cwd()) {
  const gitBin = resolveGitBin();
  if (!gitBin || !fs.existsSync(repoDir)) {
    return { ok: false, gitAvailable: Boolean(gitBin), activeCount: 0, prunableCount: 0, worktrees: [] };
  }
  try {
    const out = execFileSync(gitBin, ['worktree', 'list', '--porcelain'], {
      cwd: repoDir,
      encoding: 'utf8',
      timeout: 8000,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const worktrees = parseWorktreePorcelain(out);
    const prunableCount = worktrees.filter((w) => w.prunable).length;
    return {
      ok: true,
      gitAvailable: true,
      activeCount: worktrees.length,
      prunableCount,
      worktrees
    };
  } catch {
    // Non-git directory or git worktree unavailable.
    return { ok: false, gitAvailable: true, activeCount: 0, prunableCount: 0, worktrees: [] };
  }
}

export function pruneOrphanWorktrees(repoDir = process.cwd()) {
  const before = inspectWorktrees(repoDir);
  if (!before.ok) {
    return { ok: false, prunedCount: 0, activeCount: 0, prunableBefore: 0 };
  }
  const gitBin = resolveGitBin();
  if (before.prunableCount > 0 && gitBin) {
    try {
      execFileSync(gitBin, ['worktree', 'prune'], {
        cwd: repoDir,
        encoding: 'utf8',
        timeout: 8000,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch {
      // Best-effort prune; subsequent inspection reports true remaining state.
    }
  }
  const after = inspectWorktrees(repoDir);
  return {
    ok: after.ok,
    prunableBefore: before.prunableCount,
    prunedCount: Math.max(0, before.activeCount - after.activeCount),
    activeCount: after.activeCount
  };
}

function readFreeDiskMb(targetDir) {
  try {
    if (typeof fs.statfsSync !== 'function') return null;
    const stats = fs.statfsSync(targetDir);
    return Math.round((Number(stats.bavail) * Number(stats.bsize)) / (1024 * 1024));
  } catch {
    // Virtual filesystems may not expose statfs.
    return null;
  }
}

export function collectRuntimeHealth(repoDir = process.cwd()) {
  const mem = process.memoryUsage();
  const worktrees = inspectWorktrees(repoDir);
  return {
    capturedAt: new Date().toISOString(),
    nodeVersion: process.version,
    platform: process.platform,
    rssMb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
    heapUsedMb: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
    freeDiskMb: readFreeDiskMb(repoDir),
    hostUptimeSec: Math.round(os.uptime()),
    activeWorktrees: worktrees.activeCount,
    prunableWorktrees: worktrees.prunableCount
  };
}
