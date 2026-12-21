import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));
const LEDGER_HEAD_CACHE = new Map();

function sleepSync(ms) {
  Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

function sleepAsync(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function acquireLockFd(lockPath, staleMs) {
  try {
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now() }), 'utf8');
    return fd;
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;
    if (isLockStale(lockPath, staleMs)) {
      fs.rmSync(lockPath, { force: true });
      return acquireLockFd(lockPath, staleMs);
    }
    return null;
  }
}

export function withStateLock(repoRoot, lockName, fn, staleMs = 5000) {
  const lockPath = path.join(ensureStateDir(repoRoot), `${lockName}.lock`);
  const deadline = Date.now() + 3000;
  let fd = null;

  while (fd === null) {
    fd = acquireLockFd(lockPath, staleMs);
    if (fd !== null) break;
    if (Date.now() > deadline) throw new Error(`State lock timeout: ${lockName}`);
    sleepSync(12);
  }

  try {
    return fn();
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
    fs.rmSync(lockPath, { force: true });
  }
}

export async function withAsyncStateLock(repoRoot, lockName, fn, staleMs = 5000) {
  const lockPath = path.join(ensureStateDir(repoRoot), `${lockName}.lock`);
  const deadline = Date.now() + 3000;
  let fd = null;

  while (fd === null) {
    fd = acquireLockFd(lockPath, staleMs);
    if (fd !== null) break;
    if (Date.now() > deadline) throw new Error(`Async state lock timeout: ${lockName}`);
    await sleepAsync(10);
  }

  try {
    return await fn();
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

function getCachedLedgerHead(repoRoot, filename, fp) {
  const cacheKey = `${path.resolve(repoRoot)}::${filename}`;
  const cached = LEDGER_HEAD_CACHE.get(cacheKey);
  if (!fs.existsSync(fp)) {
    LEDGER_HEAD_CACHE.delete(cacheKey);
    return { count: 0, headHash: '0'.repeat(64) };
  }
  const stat = fs.statSync(fp);
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
    return { count: cached.count, headHash: cached.headHash };
  }
  const entries = readChainedJsonl(repoRoot, filename);
  const headHash = entries.length > 0 ? entries[entries.length - 1].hash : '0'.repeat(64);
  LEDGER_HEAD_CACHE.set(cacheKey, { size: stat.size, mtimeMs: stat.mtimeMs, count: entries.length, headHash });
  return { count: entries.length, headHash };
}

export function appendChainedJsonl(repoRoot, filename, buildUnsignedEntry) {
  return withStateLock(repoRoot, filename, () => {
    const fp = path.join(ensureStateDir(repoRoot), filename);
    const head = getCachedLedgerHead(repoRoot, filename, fp);
    const entry = buildUnsignedEntry(head.count + 1, head.headHash);
    entry.hash = crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex');
    fs.appendFileSync(fp, JSON.stringify(entry) + '\n', 'utf8');
    const stat = fs.statSync(fp);
    LEDGER_HEAD_CACHE.set(`${path.resolve(repoRoot)}::${filename}`, {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      count: head.count + 1,
      headHash: entry.hash
    });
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