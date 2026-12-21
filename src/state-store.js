import fs from 'node:fs';
import fsp from 'node:fs/promises';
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

function cacheKeyFor(repoRoot, filename) {
  return `${path.resolve(repoRoot)}::${filename}`;
}

function hitLedgerCache(key, stat) {
  const cached = LEDGER_HEAD_CACHE.get(key);
  if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
    return { count: cached.count, headHash: cached.headHash };
  }
  return null;
}

function storeLedgerCache(key, stat, count, headHash) {
  LEDGER_HEAD_CACHE.set(key, { size: stat.size, mtimeMs: stat.mtimeMs, count, headHash });
}

function parseJsonlText(raw) {
  const trimmed = String(raw || '').trim();
  return trimmed ? trimmed.split('\n').filter(Boolean).map((ln) => JSON.parse(ln)) : [];
}

function signEntry(buildUnsignedEntry, seq, prevHash) {
  const entry = buildUnsignedEntry(seq, prevHash);
  entry.hash = crypto.createHash('sha256').update(JSON.stringify(entry)).digest('hex');
  return entry;
}

export function ensureStateDir(repoRoot) {
  const dir = path.join(repoRoot, '.nightwatch-state');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function ensureStateDirAsync(repoRoot) {
  const dir = path.join(repoRoot, '.nightwatch-state');
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

function acquireLockFdSync(lockPath, staleMs) {
  try {
    const fd = fs.openSync(lockPath, 'wx');
    fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now() }), 'utf8');
    return fd;
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;
    try {
      if ((Date.now() - fs.statSync(lockPath).mtimeMs) > staleMs) fs.rmSync(lockPath, { force: true });
    } catch { /* ignore */ }
    return null;
  }
}

async function acquireLockHandleAsync(lockPath, staleMs) {
  try {
    const fh = await fsp.open(lockPath, 'wx');
    await fh.writeFile(JSON.stringify({ pid: process.pid, ts: Date.now() }), 'utf8');
    return fh;
  } catch (err) {
    if (err?.code !== 'EEXIST') throw err;
    try {
      const st = await fsp.stat(lockPath);
      if ((Date.now() - st.mtimeMs) > staleMs) await fsp.rm(lockPath, { force: true });
    } catch { /* ignore */ }
    return null;
  }
}

export function withStateLock(repoRoot, lockName, fn, staleMs = 5000) {
  const lockPath = path.join(ensureStateDir(repoRoot), `${lockName}.lock`);
  const deadline = Date.now() + 3000;
  let fd = null;
  while (fd === null) {
    fd = acquireLockFdSync(lockPath, staleMs);
    if (fd !== null) break;
    if (Date.now() > deadline) throw new Error(`State lock timeout: ${lockName}`);
    sleepSync(10);
  }
  try {
    return fn();
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
    fs.rmSync(lockPath, { force: true });
  }
}

export async function withAsyncStateLock(repoRoot, lockName, fn, staleMs = 5000) {
  const dir = await ensureStateDirAsync(repoRoot);
  const lockPath = path.join(dir, `${lockName}.lock`);
  const deadline = Date.now() + 5000;
  let fh = null;
  while (fh === null) {
    fh = await acquireLockHandleAsync(lockPath, staleMs);
    if (fh !== null) break;
    if (Date.now() > deadline) throw new Error(`Async state lock timeout: ${lockName}`);
    await sleepAsync(6);
  }
  try {
    return await fn();
  } finally {
    try { await fh.close(); } catch { /* ignore */ }
    await fsp.rm(lockPath, { force: true });
  }
}

export function verifyEntriesChain(entries) {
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

export async function atomicWriteJsonAsync(repoRoot, filename, data) {
  return withAsyncStateLock(repoRoot, filename, async () => {
    const dir = await ensureStateDirAsync(repoRoot);
    const target = path.join(dir, filename);
    const tmp = path.join(dir, `${filename}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
    await fsp.rename(tmp, target);
    return target;
  });
}

export function readChainedJsonl(repoRoot, filename) {
  try {
    const fp = path.join(ensureStateDir(repoRoot), filename);
    return fs.existsSync(fp) ? parseJsonlText(fs.readFileSync(fp, 'utf8')) : [];
  } catch {
    return [];
  }
}

export async function readChainedJsonlAsync(repoRoot, filename) {
  try {
    const dir = await ensureStateDirAsync(repoRoot);
    return parseJsonlText(await fsp.readFile(path.join(dir, filename), 'utf8'));
  } catch {
    return [];
  }
}

export function appendChainedJsonl(repoRoot, filename, buildUnsignedEntry) {
  return withStateLock(repoRoot, filename, () => {
    const fp = path.join(ensureStateDir(repoRoot), filename);
    const key = cacheKeyFor(repoRoot, filename);
    let head = { count: 0, headHash: '0'.repeat(64) };
    if (fs.existsSync(fp)) {
      const st = fs.statSync(fp);
      head = hitLedgerCache(key, st) || (() => {
        const list = readChainedJsonl(repoRoot, filename);
        const h = list.length > 0 ? list[list.length - 1].hash : '0'.repeat(64);
        storeLedgerCache(key, st, list.length, h);
        return { count: list.length, headHash: h };
      })();
    }
    const entry = signEntry(buildUnsignedEntry, head.count + 1, head.headHash);
    fs.appendFileSync(fp, JSON.stringify(entry) + '\n', 'utf8');
    storeLedgerCache(key, fs.statSync(fp), head.count + 1, entry.hash);
    return entry;
  });
}

export async function appendChainedJsonlAsync(repoRoot, filename, buildUnsignedEntry) {
  return withAsyncStateLock(repoRoot, filename, async () => {
    const dir = await ensureStateDirAsync(repoRoot);
    const fp = path.join(dir, filename);
    const key = cacheKeyFor(repoRoot, filename);
    let head = { count: 0, headHash: '0'.repeat(64) };
    try {
      const st = await fsp.stat(fp);
      const cached = hitLedgerCache(key, st);
      if (cached) {
        head = cached;
      } else {
        const list = await readChainedJsonlAsync(repoRoot, filename);
        const h = list.length > 0 ? list[list.length - 1].hash : '0'.repeat(64);
        storeLedgerCache(key, st, list.length, h);
        head = { count: list.length, headHash: h };
      }
    } catch {
      LEDGER_HEAD_CACHE.delete(key);
    }
    const entry = signEntry(buildUnsignedEntry, head.count + 1, head.headHash);
    await fsp.appendFile(fp, JSON.stringify(entry) + '\n', 'utf8');
    storeLedgerCache(key, await fsp.stat(fp), head.count + 1, entry.hash);
    return entry;
  });
}

export function verifyChainedJsonl(repoRoot, filename) {
  return verifyEntriesChain(readChainedJsonl(repoRoot, filename));
}

export async function verifyChainedJsonlAsync(repoRoot, filename) {
  return verifyEntriesChain(await readChainedJsonlAsync(repoRoot, filename));
}

export function createStateBackend(repoRoot, driver = 'FILE_ASYNC') {
  if (driver === 'MEMORY') {
    const chains = new Map();
    const docs = new Map();
    return {
      driver: 'MEMORY',
      async readChain(name) { return [...(chains.get(name) || [])]; },
      async appendChain(name, build) {
        const list = chains.get(name) || [];
        const prevHash = list.length > 0 ? list[list.length - 1].hash : '0'.repeat(64);
        const entry = signEntry(build, list.length + 1, prevHash);
        list.push(entry);
        chains.set(name, list);
        return entry;
      },
      async verifyChain(name) { return verifyEntriesChain(chains.get(name) || []); },
      async writeJson(name, data) { docs.set(name, structuredClone(data)); return name; }
    };
  }
  return {
    driver: 'FILE_ASYNC',
    readChain: (name) => readChainedJsonlAsync(repoRoot, name),
    appendChain: (name, build) => appendChainedJsonlAsync(repoRoot, name, build),
    verifyChain: (name) => verifyChainedJsonlAsync(repoRoot, name),
    writeJson: (name, data) => atomicWriteJsonAsync(repoRoot, name, data)
  };
}