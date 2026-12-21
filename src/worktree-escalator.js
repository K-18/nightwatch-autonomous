import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { executeAutonomousRemediation } from './crew-executor.js';
import { buildEnterpriseStatus } from './enterprise-governance.js';

const execFileAsync = promisify(execFile);

async function gitExec(cwd, args) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024
  });
  return String(stdout || '').trim();
}

async function cleanupWorktree(repoRoot, wtPath, branchName) {
  try { await gitExec(repoRoot, ['worktree', 'remove', '--force', wtPath]); } catch { /* ignore */ }
  try { await gitExec(repoRoot, ['branch', '-D', branchName]); } catch { /* ignore */ }
  try { await fsp.rm(wtPath, { recursive: true, force: true }); } catch { /* ignore */ }
}

export async function runWorktreeEscalation(repoRoot, options = {}) {
  const dryRun = options.dryRun !== false;
  const enterprise = buildEnterpriseStatus(repoRoot);
  if (enterprise.breaker.tripped) {
    return { ok: false, halted: true, reason: 'Cost circuit-breaker OPEN_HALTED', breaker: enterprise.breaker };
  }

  let baseCommit = 'NO_GIT';
  try {
    baseCommit = await gitExec(repoRoot, ['rev-parse', '--short', 'HEAD']);
  } catch {
    return { ok: false, error: 'Repository must be an initialized git repo with at least one commit' };
  }

  if (dryRun) {
    const preflight = executeAutonomousRemediation(repoRoot, { dryRun: true });
    return {
      ok: true,
      mode: 'WORKTREE_PREFLIGHT',
      baseCommit,
      isolatedWorktreeReady: true,
      primaryTreeUntouched: true,
      beforeDrift: preflight.beforeDrift,
      pendingFixes: preflight.appliedFixes.length,
      surfaces: preflight.surfaces,
      patchHash: preflight.patchHash
    };
  }

  const runId = crypto.randomBytes(4).toString('hex');
  const branchName = `nightwatch/wt-${runId}`;
  const wtPath = path.join(os.tmpdir(), `nw-worktree-${runId}`);

  await gitExec(repoRoot, ['worktree', 'add', '-b', branchName, wtPath, 'HEAD']);
  try {
    const execRes = executeAutonomousRemediation(wtPath, { dryRun: false });
    const unifiedDiff = await gitExec(wtPath, ['diff']);
    const diffHash = crypto.createHash('sha256').update(unifiedDiff || 'NO_DIFF').digest('hex');

    return {
      ok: true,
      mode: 'ISOLATED_GIT_WORKTREE_LIVE',
      baseCommit,
      branchName,
      isolatedWorktreeReady: true,
      primaryTreeUntouched: true,
      beforeDrift: execRes.beforeDrift,
      afterDrift: execRes.afterDrift,
      verifiedReduction: execRes.verifiedReduction,
      appliedFixes: execRes.appliedFixes,
      diffBytes: Buffer.byteLength(unifiedDiff, 'utf8'),
      diffPreview: unifiedDiff.slice(0, 1200),
      diffHash
    };
  } finally {
    await cleanupWorktree(repoRoot, wtPath, branchName);
  }
}