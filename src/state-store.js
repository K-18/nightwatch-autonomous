import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

export function ensureStateDir(repoRoot) {
  const dir = path.join(repoRoot, '.nightwatch-state');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function isLockStale(lockPath, staleMs) {
  try {
    const stat = fs.statSync(lockPath);
    return (Date.now() - stat.mtimeMs) > staleMs;
  } catch {
    return false;
  }
}

export function withStateLock(repoRoot, lockName, fn, staleMs = 5000) {
  const lockPath = path.join(ensureStateDir(repoRoot), `${lockName}.lock`);
  const deadline = Date.now() + 3000;
  let fd = null;

  while (fd === null) {
    try {
      fd = fs.openSync(lockPath, 'wx');
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now() }), 'utf8');
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      if (isLockStale(lockPath, staleMs)) {
        fs.rmSync(lockPath, { force: true });
        continue;
      }
      if (Date.now() > deadline) throw new Error(`State lock timeout: ${lockName}`);
      sleepSync(12);
    }
  }

  try {
    return fn();
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
    fs.rmSync(lockPath, { force: true });
  }
}

export function atomicWriteJson(repoRoot, filename, data) {
  return withStateLock(repoRoot, filename, () => {
    const dir = ensureStateDir(repoRoot);
    const target = path.join(dir, filename);
    const tmp = path.join(dir, `${filename}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, target);
    return target;
  });
}

export function readChainedJsonl(repoRoot, filename) {
  try {
    const fp = path.join(ensureStateDir(repoRoot), filename);
    if (!fs.existsSync(fp)) return [];
    return fs.readFileSync(fp, 'utf8').trim().split('\n').filter(Boolean).map((ln) => JSON.parse(ln));
  } catch {
    return [];
  }
}

export function appendChainedJsonl(repoRoot, filename, buildUnsignedEntry) {
  return withStateLock(repoRoot, filename, () => {
    const fp = path.join(ensureStateDir(repoRoot), filename);
    const existing = readChainedJsonl(repoRoot, filename);
    const prevHash = existing.length > 0 ? existing[existing.length - 1].hash : '0'.repeat(64);
    const entry = buildUnsignedEntry(existing.length + 1, prevHash);
    entry.hash = crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex');
    fs.appendFileSync(fp, JSON.stringify(entry) + '\n', 'utf8');
    return entry;
  });
}

export function verifyChainedJsonl(repoRoot, filename) {
  const entries = readChainedJsonl(repoRoot, filename);
  let prevHash = '0'.repeat(64);
  for (let i = 0; i < entries.length; i += 1) {
    const { hash, ...unsigned } = entries[i];
    if (unsigned.prevHash !== prevHash) {
      return { ok: false, count: entries.length, brokenAtSeq: i + 1, reason: 'prevHash mismatch' };
    }
    const expected = crypto.createHash('sha256').update(JSON.stringify(unsigned)).digest('hex');
    if (hash !== expected) {
      return { ok: false, count: entries.length, brokenAtSeq: i + 1, reason: 'SHA-256 hash mismatch' };
    }
    prevHash = hash;
  }
  return { ok: true, count: entries.length, headHash: prevHash };
}