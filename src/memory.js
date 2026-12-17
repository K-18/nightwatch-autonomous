import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { FileMemoryStore, createMemoryRecord } from '@future-agi/omega-memory';
import { redactSecrets } from './security.js';

export const MEMORY_TYPES = Object.freeze({
  PATCH_FAILURE: 'patch_failure',
  CODEBASE_PATTERN: 'codebase_pattern',
  HUMAN_FEEDBACK: 'human_feedback'
});

const DEFAULT_WORKSPACE_ID = 'nightwatch';
const DEFAULT_RISK_THRESHOLDS = Object.freeze({
  maxFilesForSafeReady: 2,
  maxDiffLinesForSafeReady: 80,
  requireCanaryPass: true
});

export function computeErrorHash(file, ruleId, errorMessage = '') {
  const normalized = `${String(file || '').trim()}|${String(ruleId || '').trim()}|${String(errorMessage || '').trim()}`;
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

function extractRecords(result) {
  if (Array.isArray(result)) return result;
  if (result && Array.isArray(result.records)) return result.records;
  if (result && Array.isArray(result.items)) return result.items;
  return [];
}

function sanitizeText(value) {
  return redactSecrets(String(value ?? '')).trim();
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export class NightWatchMemory {
  constructor(options = {}) {
    this.stateDir = options.stateDir || join(process.cwd(), '.nightwatch-state');
    this.memoryFile = options.memoryFile || join(this.stateDir, 'omega-memory.json');
    this.workspaceId = options.workspaceId || DEFAULT_WORKSPACE_ID;
    this.shiftStartedAt = options.shiftStartedAt || new Date().toISOString();
    this.reusedIds = new Set();

    mkdirSync(dirname(this.memoryFile), { recursive: true });
    this.store = new FileMemoryStore(this.memoryFile, {
      sourceTimeEnvelope: true
    });
  }

  async _putChannelRecord(type, content, tags, importance, metadata) {
    const safeContent = sanitizeText(content);
    const nowIso = new Date().toISOString();
    const fullMetadata = {
      ...metadata,
      nightwatchType: type,
      recordedAt: nowIso,
      source: { timestamp: nowIso }
    };

    const record = createMemoryRecord({
      scope: 'workspace',
      workspaceId: this.workspaceId,
      content: safeContent,
      tags: Array.from(new Set([type, ...tags.filter(Boolean)])),
      importance,
      metadata: fullMetadata
    });

    if (!record.metadata || record.metadata.nightwatchType !== type) {
      record.metadata = { ...(record.metadata || {}), ...fullMetadata };
    }

    const saved = await this.store.put(record);
    if (typeof this.store.flush === 'function') {
      await this.store.flush();
    }
    return saved;
  }

  async listAll(type = null) {
    const raw = await this.store.list();
    const records = extractRecords(raw).filter((r) => {
      if (!r || (r.workspaceId && r.workspaceId !== this.workspaceId)) return false;
      if (!type) return true;
      const metaType = r.metadata?.nightwatchType;
      const hasTag = Array.isArray(r.tags) && r.tags.includes(type);
      return metaType === type || hasTag;
    });
    return records;
  }

  /**
   * Channel 1: Failure Signatures (type: "patch_failure")
   */
  async recordPatchFailure({ file, ruleId, failedApproach, reason, errorMessage = '' }) {
    const safeFile = sanitizeText(file);
    const safeRule = sanitizeText(ruleId);
    const safeApproach = sanitizeText(failedApproach);
    const safeReason = sanitizeText(reason || errorMessage);
    const errorHash = computeErrorHash(safeFile, safeRule, safeReason);

    const content = `Patch failure on ${safeFile} [${safeRule}]: Do NOT try "${safeApproach}" again; failed because ${safeReason}.`;
    const saved = await this._putChannelRecord(
      MEMORY_TYPES.PATCH_FAILURE,
      content,
      [`file:${safeFile}`, `rule:${safeRule}`, `err:${errorHash}`],
      0.9,
      {
        file: safeFile,
        ruleId: safeRule,
        errorHash,
        failedApproach: safeApproach,
        reason: safeReason
      }
    );

    return { record: saved, errorHash };
  }

  async getFailureCount({ file, ruleId, errorHash = null }) {
    const failures = await this.listAll(MEMORY_TYPES.PATCH_FAILURE);
    return failures.filter((r) => {
      const m = r.metadata || {};
      if (errorHash && m.errorHash === errorHash) return true;
      return m.file === file && m.ruleId === ruleId;
    }).length;
  }

  async getAvoidancePrompt({ file, ruleId }) {
    const failures = await this.listAll(MEMORY_TYPES.PATCH_FAILURE);
    const matching = failures.filter((r) => {
      const m = r.metadata || {};
      return m.file === file || (ruleId && m.ruleId === ruleId);
    });

    if (matching.length === 0) return '';

    const lines = matching.map((r) => {
      if (r.id) this.reusedIds.add(r.id);
      const m = r.metadata || {};
      if (m.failedApproach && m.reason) {
        return `- Do NOT try "${m.failedApproach}" again (${m.file || 'target'} / ${m.ruleId || 'rule'}); it failed because: ${m.reason}`;
      }
      return `- ${r.content}`;
    });

    return `Episodic failure memory from @future-agi/omega-memory:\n${lines.join('\n')}`;
  }

  /**
   * Channel 2: Repo Conventions (type: "codebase_pattern")
   */
  async recordCodebasePattern({ pattern, category = 'convention', sourceFile = '' }) {
    const safePattern = sanitizeText(pattern);
    const existing = await this.listAll(MEMORY_TYPES.CODEBASE_PATTERN);
    const duplicate = existing.find((r) => r.metadata?.pattern === safePattern);
    if (duplicate) {
      if (duplicate.id) this.reusedIds.add(duplicate.id);
      return { record: duplicate, deduplicated: true };
    }

    const saved = await this._putChannelRecord(
      MEMORY_TYPES.CODEBASE_PATTERN,
      safePattern,
      [`category:${category}`],
      0.8,
      {
        pattern: safePattern,
        category: sanitizeText(category),
        sourceFile: sanitizeText(sourceFile)
      }
    );

    return { record: saved, deduplicated: false };
  }

  async getCodebasePatternsPrompt() {
    const patterns = await this.listAll(MEMORY_TYPES.CODEBASE_PATTERN);
    if (patterns.length === 0) return '';

    const lines = patterns.map((r) => {
      if (r.id) this.reusedIds.add(r.id);
      return `- ${r.metadata?.pattern || r.content}`;
    });

    return `Repository conventions from @future-agi/omega-memory:\n${lines.join('\n')}`;
  }

  /**
   * Channel 3: Human Preference Weights (type: "human_feedback")
   */
  async recordHumanFeedback({ branch, decision, filesChanged = 1, diffLines = 0, note = '' }) {
    const normalizedDecision = decision === 'merged' ? 'merged' : 'rejected';
    const safeBranch = sanitizeText(branch);
    const safeNote = sanitizeText(note);
    const content = `Human ${normalizedDecision} branch ${safeBranch} (${filesChanged} files, ${diffLines} lines). ${safeNote}`.trim();

    const saved = await this._putChannelRecord(
      MEMORY_TYPES.HUMAN_FEEDBACK,
      content,
      [`decision:${normalizedDecision}`, `branch:${safeBranch}`],
      0.85,
      {
        branch: safeBranch,
        decision: normalizedDecision,
        filesChanged: Number(filesChanged) || 0,
        diffLines: Number(diffLines) || 0,
        note: safeNote
      }
    );

    return saved;
  }

  async getRiskThresholds() {
    const feedback = await this.listAll(MEMORY_TYPES.HUMAN_FEEDBACK);
    let maxFiles = DEFAULT_RISK_THRESHOLDS.maxFilesForSafeReady;
    let maxDiffLines = DEFAULT_RISK_THRESHOLDS.maxDiffLinesForSafeReady;

    for (const r of feedback) {
      if (r.id) this.reusedIds.add(r.id);
      const decision = r.metadata?.decision;
      if (decision === 'rejected') {
        maxFiles -= 1;
        maxDiffLines -= 20;
      } else if (decision === 'merged') {
        maxFiles += 1;
        maxDiffLines += 15;
      }
    }

    return {
      maxFilesForSafeReady: clamp(maxFiles, 1, 5),
      maxDiffLinesForSafeReady: clamp(maxDiffLines, 25, 160),
      requireCanaryPass: DEFAULT_RISK_THRESHOLDS.requireCanaryPass,
      feedbackSamples: feedback.length
    };
  }

  /**
   * Morning Report Visibility: "Lessons Learned Tonight" panel
   */
  async getShiftLessonsSummary() {
    const all = await this.listAll();
    const failures = all.filter((r) => r.metadata?.nightwatchType === MEMORY_TYPES.PATCH_FAILURE);
    const patterns = all.filter((r) => r.metadata?.nightwatchType === MEMORY_TYPES.CODEBASE_PATTERN);
    const feedback = all.filter((r) => r.metadata?.nightwatchType === MEMORY_TYPES.HUMAN_FEEDBACK);
    const createdThisShift = all.filter((r) => (r.metadata?.recordedAt || '') >= this.shiftStartedAt);
    const riskThresholds = await this.getRiskThresholds();

    return {
      totalEntries: all.length,
      createdThisShift: createdThisShift.length,
      reusedCount: this.reusedIds.size,
      channels: {
        patchFailures: failures.length,
        codebasePatterns: patterns.length,
        humanFeedback: feedback.length
      },
      riskThresholds,
      lessons: all.slice(-15).map((r) => ({
        id: r.id,
        type: r.metadata?.nightwatchType || 'unknown',
        content: r.content,
        recordedAt: r.metadata?.recordedAt || null,
        reused: Boolean(r.id && this.reusedIds.has(r.id))
      }))
    };
  }
}

export function createNightWatchMemory(options = {}) {
  return new NightWatchMemory(options);
}
