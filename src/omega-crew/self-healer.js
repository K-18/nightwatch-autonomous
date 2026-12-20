import fs from 'node:fs';
import path from 'node:path';
import { pruneOrphanWorktrees } from './worktree-hygiene.js';
import { sanitizeJsonlTail, recordCycleRollback } from './omega-promotion-ledger.js';

export const SELF_HEALER_SCHEMA_VERSION = 'nightwatch-self-healer-v1';

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function readLockOwner(lockPath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    return { pid: Number(parsed?.pid || 0), startedAt: parsed?.startedAt || null };
  } catch {
    return { pid: 0, startedAt: null };
  }
}

export function acquireShiftLock(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const lockPath = path.join(outDir, '.shift.lock');
  let staleLockRecovered = false;
  let stalePid = null;

  if (fs.existsSync(lockPath)) {
    const owner = readLockOwner(lockPath);
    if (owner.pid && owner.pid !== process.pid && isProcessAlive(owner.pid)) {
      throw new Error(`SHIFT_LOCK_HELD: another NightWatch shift (PID ${owner.pid}) owns ${lockPath}`);
    }
    staleLockRecovered = true;
    stalePid = owner.pid || null;
    fs.rmSync(lockPath, { force: true });
  }

  const payload = {
    schemaVersion: SELF_HEALER_SCHEMA_VERSION,
    pid: process.pid,
    startedAt: new Date().toISOString()
  };
  fs.writeFileSync(lockPath, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
  return { lockPath, pid: process.pid, staleLockRecovered, stalePid };
}

export function releaseShiftLock(lockHandle) {
  if (!lockHandle?.lockPath || !fs.existsSync(lockHandle.lockPath)) return false;
  const owner = readLockOwner(lockHandle.lockPath);
  if (owner.pid === lockHandle.pid || owner.pid === 0) {
    fs.rmSync(lockHandle.lockPath, { force: true });
    return true;
  }
  return false;
}

export function runBootSelfHeal({ outDir, targetRepo }) {
  const worktrees = pruneOrphanWorktrees(targetRepo);
  const healedFiles = [];
  const targets = [
    path.join(outDir, 'telemetry.jsonl'),
    path.join(outDir, 'omega-trajectdb.jsonl'),
    path.join(outDir, 'omega-promotion-ledger.jsonl')
  ];
  let totalRemovedCorruptLines = 0;

  for (const filePath of targets) {
    const res = sanitizeJsonlTail(filePath);
    if (res.removedCorruptLines > 0) {
      totalRemovedCorruptLines += res.removedCorruptLines;
      healedFiles.push({ file: path.basename(filePath), removedCorruptLines: res.removedCorruptLines });
    }
  }

  return {
    schemaVersion: SELF_HEALER_SCHEMA_VERSION,
    prunedWorktrees: worktrees.prunedCount,
    activeWorktrees: worktrees.activeCount,
    totalRemovedCorruptLines,
    healedFiles
  };
}

export function runCycleFailureHeal({
  ledgerPath,
  cycle,
  durableRunId,
  targetRepo,
  previousPromotedDecisionId = null,
  reason = 'cycle-anomaly'
}) {
  const worktrees = pruneOrphanWorktrees(targetRepo);
  let rollback = null;
  if (previousPromotedDecisionId) {
    rollback = recordCycleRollback({
      ledgerPath,
      cycle,
      durableRunId,
      rolledBackDecisionId: previousPromotedDecisionId,
      reason
    });
  }
  return {
    schemaVersion: SELF_HEALER_SCHEMA_VERSION,
    healedAt: new Date().toISOString(),
    prunedWorktrees: worktrees.prunedCount,
    rollbackTriggered: Boolean(rollback),
    rollback
  };
}
