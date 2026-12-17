import { createHash } from 'node:crypto';

export function computeFileDigest(content = '') {
  return createHash('sha256').update(String(content), 'utf8').digest('hex');
}

export function computeMemoryConfidence(entry, { nowMs = Date.now(), halfLifeMs = 7 * 24 * 60 * 60 * 1000 } = {}) {
  const base = typeof entry?.confidence === 'number' ? entry.confidence : 0.8;
  const createdMs = entry?.createdAt ? Date.parse(entry.createdAt) : nowMs;
  const ageMs = Math.max(0, nowMs - (Number.isFinite(createdMs) ? createdMs : nowMs));
  const decayFactor = Math.pow(0.5, ageMs / Math.max(1, halfLifeMs));
  return Number(Math.max(0, Math.min(1, base * decayFactor)).toFixed(4));
}

export function isMemoryStale(entry, currentFileDigests = {}) {
  if (!entry?.file || !entry?.fileDigest) return false;
  const currentDigest = currentFileDigests[entry.file];
  if (!currentDigest) return false;
  return currentDigest !== entry.fileDigest;
}

export function filterActiveMemories(
  entries = [],
  { nowMs = Date.now(), minConfidence = 0.25, currentFileDigests = {} } = {}
) {
  const active = [];
  const pruned = [];

  for (const entry of entries) {
    const confidence = computeMemoryConfidence(entry, { nowMs });
    const stale = isMemoryStale(entry, currentFileDigests);
    if (stale || confidence < minConfidence) {
      pruned.push({ ...entry, confidence, stale });
    } else {
      active.push({ ...entry, confidence, stale: false });
    }
  }

  return { active, pruned };
}
