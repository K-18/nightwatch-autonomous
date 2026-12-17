import { createHash } from 'node:crypto';

const REDACT_RE = /(Bearer\s+[A-Za-z0-9._\-]+|(?:token|api[_-]?key|secret|password)\s*[:=]\s*['"]?[^\s'"]+['"]?)/gi;

export function sanitizeLogText(text = '') {
  return String(text).replace(REDACT_RE, '[REDACTED]');
}

export function createRunManifest({ shiftId, workspaceDir, dryRun = true }) {
  return {
    shiftId,
    workspaceDir,
    dryRun: Boolean(dryRun),
    startedAt: new Date().toISOString(),
    completedAt: null,
    entries: [],
    digest: null
  };
}

export function recordToolCall(
  manifest,
  { tool, command = '', exitCode = 0, durationMs = 0, outputSummary = '' }
) {
  const entry = {
    seq: manifest.entries.length + 1,
    timestamp: new Date().toISOString(),
    tool,
    command: sanitizeLogText(command),
    exitCode: Number(exitCode),
    durationMs: Math.max(0, Number(durationMs) || 0),
    outputSummary: sanitizeLogText(outputSummary).slice(0, 500)
  };
  manifest.entries.push(entry);
  return entry;
}

export function finalizeRunManifest(manifest) {
  manifest.completedAt = new Date().toISOString();
  const payload = JSON.stringify({
    shiftId: manifest.shiftId,
    workspaceDir: manifest.workspaceDir,
    dryRun: manifest.dryRun,
    startedAt: manifest.startedAt,
    completedAt: manifest.completedAt,
    entries: manifest.entries
  });
  manifest.digest = createHash('sha256').update(payload, 'utf8').digest('hex');
  return manifest;
}
