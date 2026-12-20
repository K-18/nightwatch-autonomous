import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { FileMemoryStore, InMemoryMemoryStore } from '@future-agi/omega-memory';

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = filePath + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function fingerprintSignal(category, detail) {
  return crypto.createHash('sha256').update(category + '|' + detail).digest('hex').slice(0, 16);
}

export class OmegaCrewMemory {
  constructor(snapshotPath) {
    this.snapshotPath = snapshotPath;
    this.fileStorePath = snapshotPath.replace(/\.json$/, '.omega-store.json');
    this.backendMode = 'omega-file-memory-store';
    this.store = new FileMemoryStore(this.fileStorePath);
    this.state = readJsonSafe(snapshotPath, {
      schema: 'omega-episodic-memory-v2',
      backend: this.backendMode,
      totalLookups: 0,
      totalHits: 0,
      entries: {}
    });
  }

  async putOmegaRecord(record) {
    try {
      return await this.store.put(record);
    } catch (err) {
      if (err?.code === 'EPERM' && this.backendMode === 'omega-file-memory-store') {
        this.backendMode = 'omega-inmemory-with-atomic-snapshot';
        this.store = new InMemoryMemoryStore();
        this.state.backend = this.backendMode;
        return await this.store.put(record);
      }
      throw err;
    }
  }

  async recordCycleSignals(cycleNum, signals) {
    let hits = 0;
    let novel = 0;
    for (const sig of signals) {
      const fp = fingerprintSignal(sig.category, sig.detail);
      this.state.totalLookups += 1;
      const existing = this.state.entries[fp];
      if (existing) {
        existing.seenCount += 1;
        existing.lastSeenCycle = cycleNum;
        hits += 1;
        this.state.totalHits += 1;
      } else {
        const saved = await this.putOmegaRecord({
          scope: 'global',
          kind: 'fact',
          content: sig.category + ': ' + sig.detail,
          tags: ['nightwatch', sig.category, 'cycle-' + cycleNum],
          importance: 0.85
        });
        this.state.entries[fp] = {
          omegaMemoryId: saved.id,
          category: sig.category,
          detail: sig.detail,
          firstSeenCycle: cycleNum,
          lastSeenCycle: cycleNum,
          seenCount: 1
        };
        novel += 1;
      }
    }
    this.state.backend = this.backendMode;
    this.state.lastUpdatedAt = new Date().toISOString();
    writeJsonAtomic(this.snapshotPath, this.state);
    return {
      backend: this.backendMode,
      hits,
      novel,
      totalHits: this.state.totalHits,
      totalLookups: this.state.totalLookups,
      uniqueSignals: Object.keys(this.state.entries).length
    };
  }

  async recordFailureLesson(cycleNum, { targetFile = 'repo', reason = 'gate-failure', anomalies = [] } = {}) {
    const detail = String(targetFile) + '|reason=' + String(reason);
    const fp = fingerprintSignal('patch_failure', detail);
    const saved = await this.putOmegaRecord({
      scope: 'global',
      kind: 'fact',
      content: 'patch_failure: ' + detail + ' anomalies=' + (Array.isArray(anomalies) ? anomalies.join(',') : ''),
      tags: ['nightwatch', 'patch_failure', 'cycle-' + cycleNum],
      importance: 0.95
    });
    if (!this.state.failureLessons) this.state.failureLessons = {};
    this.state.failureLessons[fp] = {
      omegaMemoryId: saved.id,
      targetFile: String(targetFile),
      reason: String(reason),
      anomalies: Array.isArray(anomalies) ? anomalies.slice(0, 8) : [],
      cycle: Number(cycleNum),
      recordedAt: new Date().toISOString()
    };
    this.state.backend = this.backendMode;
    this.state.lastUpdatedAt = new Date().toISOString();
    writeJsonAtomic(this.snapshotPath, this.state);
    return {
      recorded: true,
      fingerprint: fp,
      omegaMemoryId: saved.id,
      totalFailureLessons: Object.keys(this.state.failureLessons).length
    };
  }

  getFailureLessonsForTarget(targetFile) {
    const lessons = Object.values(this.state.failureLessons || {});
    if (!targetFile) return lessons;
    return lessons.filter((l) => l.targetFile === targetFile || l.targetFile === 'repo');
  }
}
