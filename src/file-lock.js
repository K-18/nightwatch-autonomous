import fs from 'node:fs';
import { join } from 'node:path';
import crypto from 'node:crypto';

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function getFileLockPath(lockDir, targetFile) {
  const hash = crypto.createHash('sha256').update(String(targetFile)).digest('hex').slice(0, 12);
  return join(lockDir, `.nw-file-${hash}.lock`);
}

export function releaseFileLock(lockDir, targetFile) {
  try {
    fs.rmSync(getFileLockPath(lockDir, targetFile), { force: true });
  } catch {}
}

export function acquireFileLock(lockDir, targetFile, owner = 'nightwatch', ttlMs = 300000) {
  fs.mkdirSync(lockDir, { recursive: true });
  const lockPath = getFileLockPath(lockDir, targetFile);
  const payload = JSON.stringify({
    pid: process.pid,
    owner,
    targetFile,
    createdAt: Date.now(),
    ttlMs
  });

  const tryCreate = () => {
    fs.writeFileSync(lockPath, payload, { encoding: 'utf8', flag: 'wx' });
    return { ok: true, lockPath, release: () => releaseFileLock(lockDir, targetFile) };
  };

  try {
    return tryCreate();
  } catch (err) {
    if (err?.code !== 'EEXIST') {
      return { ok: false, reason: `lock_error_${err?.code || 'unknown'}` };
    }
    try {
      const existing = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      const expired = Date.now() - Number(existing.createdAt || 0) > Number(existing.ttlMs || ttlMs);
      const dead = !isPidAlive(Number(existing.pid));
      if (expired || dead) {
        fs.rmSync(lockPath, { force: true });
        return tryCreate();
      }
      return { ok: false, reason: `file_locked_by_${existing.owner}_pid_${existing.pid}` };
    } catch {
      fs.rmSync(lockPath, { force: true });
      try {
        return tryCreate();
      } catch {
        return { ok: false, reason: 'file_lock_contention' };
      }
    }
  }
}
