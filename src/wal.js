import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  appendFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
  statSync,
  readdirSync,
  openSync,
  closeSync
} from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_STATE_DIR = resolve('.nightwatch-state');
export const MAX_SEGMENT_BYTES = 2 * 1024 * 1024; // 2 MB
export const GENESIS_HASH = '0'.repeat(64);

/**
 * Ensures the target state directory exists.
 * @param {string} stateDir
 */
export function ensureStateDir(stateDir = DEFAULT_STATE_DIR) {
  if (!existsSync(stateDir)) {
    mkdirSync(stateDir, { recursive: true });
  }
}

/**
 * Computes deterministic entry hash from canonical properties.
 * @param {{ index: number, timestamp: string, type: string, data: unknown, prevHash: string }} entry
 * @returns {string}
 */
export function computeEntryHash(entry) {
  const payload = `${entry.index}|${entry.timestamp}|${entry.type}|${JSON.stringify(entry.data)}|${entry.prevHash}`;
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * Lists all WAL segment files in chronological order.
 * @param {string} stateDir
 * @returns {string[]}
 */
export function getWalFiles(stateDir = DEFAULT_STATE_DIR) {
  ensureStateDir(stateDir);
  const files = readdirSync(stateDir);
  const segmentFiles = files
    .filter(f => /^wal\.\d+\.jsonl$/.test(f))
    .sort((a, b) => {
      const tsA = Number(a.split('.')[1]);
      const tsB = Number(b.split('.')[1]);
      return tsA - tsB;
    })
    .map(f => join(stateDir, f));

  const activeWal = join(stateDir, 'wal.jsonl');
  if (existsSync(activeWal)) {
    segmentFiles.push(activeWal);
  }
  return segmentFiles;
}

/**
 * Reads and parses all entries from all WAL files in sequence.
 * @param {string} stateDir
 * @returns {Array<{ index: number, timestamp: string, type: string, data: unknown, prevHash: string, entryHash: string }>}
 */
export function readWalEntries(stateDir = DEFAULT_STATE_DIR) {
  const files = getWalFiles(stateDir);
  const entries = [];

  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const lines = content.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.length > 0) {
        entries.push(JSON.parse(trimmed));
      }
    }
  }

  return entries;
}

/**
 * Gets the last entry in the WAL or null if empty.
 * @param {string} stateDir
 * @returns {object|null}
 */
export function getLastWalEntry(stateDir = DEFAULT_STATE_DIR) {
  const entries = readWalEntries(stateDir);
  return entries.length > 0 ? entries[entries.length - 1] : null;
}

/**
 * Rotates wal.jsonl if it exceeds the maximum segment size.
 * @param {string} walPath
 */
function rotateWalIfNeeded(walPath) {
  if (!existsSync(walPath)) {
    return;
  }
  const stats = statSync(walPath);
  if (stats.size >= MAX_SEGMENT_BYTES) {
    const rotatedName = `wal.${Date.now()}.jsonl`;
    const rotatedPath = join(resolve(walPath, '..'), rotatedName);
    renameSync(walPath, rotatedPath);
  }
}

/**
 * Appends a new event to the crash-safe Write-Ahead Log with hash chaining.
 * @param {string} stateDir
 * @param {string} type
 * @param {unknown} data
 * @returns {object}
 */
export function appendWal(stateDir = DEFAULT_STATE_DIR, type, data = {}) {
  ensureStateDir(stateDir);
  const walPath = join(stateDir, 'wal.jsonl');
  rotateWalIfNeeded(walPath);

  const lastEntry = getLastWalEntry(stateDir);
  const index = lastEntry ? lastEntry.index + 1 : 1;
  const prevHash = lastEntry ? lastEntry.entryHash : GENESIS_HASH;
  const timestamp = new Date().toISOString();

  const entryHeader = { index, timestamp, type, data, prevHash };
  const entryHash = computeEntryHash(entryHeader);
  const entry = { ...entryHeader, entryHash };

  appendFileSync(walPath, `${JSON.stringify(entry)}\n`, 'utf8');
  return entry;
}

/**
 * Validates a single WAL entry against its predecessor and hash integrity.
 * @param {object} entry
 * @param {object|null} prevEntry
 * @param {number} expectedIndex
 * @returns {string|null} Error message or null if valid.
 */
function validateEntry(entry, prevEntry, expectedIndex) {
  if (entry.index !== expectedIndex) {
    return `Index mismatch at entry ${entry.index}: expected ${expectedIndex}`;
  }
  const expectedPrevHash = prevEntry ? prevEntry.entryHash : GENESIS_HASH;
  if (entry.prevHash !== expectedPrevHash) {
    return `Previous hash mismatch at index ${entry.index}`;
  }
  const calculatedHash = computeEntryHash(entry);
  if (entry.entryHash !== calculatedHash) {
    return `Hash integrity failure at index ${entry.index}`;
  }
  return null;
}

/**
 * Verifies the integrity of the entire WAL hash chain.
 * @param {string} stateDir
 * @returns {{ valid: boolean, count: number, lastHash: string|null, error?: string }}
 */
export function verifyLedger(stateDir = DEFAULT_STATE_DIR) {
  const entries = readWalEntries(stateDir);
  if (entries.length === 0) {
    return { valid: true, count: 0, lastHash: null };
  }

  let prevEntry = null;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const errorMsg = validateEntry(entry, prevEntry, i + 1);
    if (errorMsg) {
      return { valid: false, count: i, lastHash: prevEntry?.entryHash ?? null, error: errorMsg };
    }
    prevEntry = entry;
  }

  return { valid: true, count: entries.length, lastHash: prevEntry.entryHash };
}

/**
 * Writes an atomic checkpoint using a write-tmp-and-rename pattern.
 * @param {string} stateDir
 * @param {unknown} checkpointData
 * @returns {string} Path to the checkpoint file.
 */
export function writeCheckpoint(stateDir = DEFAULT_STATE_DIR, checkpointData) {
  ensureStateDir(stateDir);
  const checkpointPath = join(stateDir, 'checkpoint.json');
  const tmpPath = join(stateDir, `checkpoint.tmp.${Date.now()}`);

  const payload = JSON.stringify(checkpointData, null, 2);
  writeFileSync(tmpPath, payload, 'utf8');
  renameSync(tmpPath, checkpointPath);

  return checkpointPath;
}

/**
 * Reads the latest checkpoint file if available.
 * @param {string} stateDir
 * @returns {object|null}
 */
export function readCheckpoint(stateDir = DEFAULT_STATE_DIR) {
  const checkpointPath = join(stateDir, 'checkpoint.json');
  if (!existsSync(checkpointPath)) {
    return null;
  }
  try {
    const content = readFileSync(checkpointPath, 'utf8');
    return JSON.parse(content);
  } catch {
    return null;
  }
}

/**
 * Checks whether a given process ID is active and running.
 * @param {number} pid
 * @returns {boolean}
 */
export function isProcessAlive(pid) {
  if (!pid || typeof pid !== 'number' || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/**
 * Inspects an existing lock file and reclaims it if the owning process is dead.
 * @param {string} lockPath
 * @returns {boolean} True if lock was reclaimed and deleted, false otherwise.
 */
function tryReclaimStaleLock(lockPath) {
  try {
    const content = readFileSync(lockPath, 'utf8');
    const lockData = JSON.parse(content);
    if (!isProcessAlive(lockData.pid)) {
      unlinkSync(lockPath);
      return true;
    }
  } catch {
    // If lockfile is corrupted or unreadable, remove it
    try {
      unlinkSync(lockPath);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Acquires the single-worker lock, reclaiming stale lockfiles if owner is dead.
 * @param {string} stateDir
 * @returns {string} Lock file path.
 */
export function acquireLock(stateDir = DEFAULT_STATE_DIR) {
  ensureStateDir(stateDir);
  const lockPath = join(stateDir, 'nightwatch.lock');
  const lockPayload = JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const fd = openSync(lockPath, 'wx');
      writeFileSync(fd, lockPayload, 'utf8');
      closeSync(fd);
      return lockPath;
    } catch (err) {
      if (err.code === 'EEXIST') {
        const reclaimed = tryReclaimStaleLock(lockPath);
        if (!reclaimed) {
          throw new Error(`NightWatch lock held by active process (lockfile: ${lockPath})`);
        }
      } else {
        throw err;
      }
    }
  }
  throw new Error(`Failed to acquire lock at ${lockPath}`);
}

/**
 * Releases the worker lock if owned by current process.
 * @param {string} stateDir
 */
export function releaseLock(stateDir = DEFAULT_STATE_DIR) {
  const lockPath = join(stateDir, 'nightwatch.lock');
  if (!existsSync(lockPath)) {
    return;
  }
  try {
    const content = readFileSync(lockPath, 'utf8');
    const lockData = JSON.parse(content);
    if (lockData.pid === process.pid) {
      unlinkSync(lockPath);
    }
  } catch {
    // Best-effort cleanup
  }
}

// CLI handler for --verify
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--verify')) {
    const result = verifyLedger();
    if (result.valid) {
      console.log(`WAL ledger verified successfully (${result.count} entries).`);
      process.exit(0);
    } else {
      console.error(`WAL ledger verification FAILED: ${result.error}`);
      process.exit(1);
    }
  }
}
