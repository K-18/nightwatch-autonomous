import fs from 'node:fs';
import path from 'node:path';

const SECRET_PATTERNS = [
  /ghp_[A-Za-z0-9]{36}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN (RSA|EC|OPENSSH|PRIVATE) KEY-----/,
  /(?:SONAR_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY)\s*[:=]\s*['"]?[A-Za-z0-9_\-]{16,}['"]?/i
];

const PROTECTED_PREFIXES = ['.github/workflows/', 'sonar-project.properties'];
const IGNORED_AUDIT_FILES = new Set(['.env.example', 'README.md']);

const DEFAULT_BLAST_RADIUS_LIMITS = { maxFiles: 8, maxLines: 300 };

function normalizeGuardPath(rawPath) {
  const slash = String(rawPath || '').trim().replaceAll('\\', '/');
  const normalized = path.posix.normalize(slash);
  const stripped = normalized.replace(/^\.?\/+/, '');
  return { normalized, stripped, lower: stripped.toLowerCase() };
}

export function evaluateBlastRadius(changes = [], limits = DEFAULT_BLAST_RADIUS_LIMITS) {
  const list = Array.isArray(changes) ? changes : [];
  const maxFiles = limits?.maxFiles ?? DEFAULT_BLAST_RADIUS_LIMITS.maxFiles;
  const maxLines = limits?.maxLines ?? DEFAULT_BLAST_RADIUS_LIMITS.maxLines;
  const violations = [];
  let totalLines = 0;

  for (const ch of list) {
    const { normalized, stripped, lower } = normalizeGuardPath(ch?.file);
    const rawLines = ch?.linesChanged === undefined ? 0 : Number(ch.linesChanged);

    if (!Number.isFinite(rawLines) || rawLines < 0) {
      violations.push(`Invalid line count on ${stripped || '(unknown)'}: ${ch?.linesChanged}`);
    } else {
      totalLines += rawLines;
    }

    if (normalized === '..' || normalized.startsWith('../')) {
      violations.push(`Path traversal blocked: ${normalized}`);
    } else if (PROTECTED_PREFIXES.some((p) => lower.startsWith(p.toLowerCase()))) {
      violations.push(`Protected path touched: ${stripped}`);
    }
  }

  if (list.length > maxFiles) {
    violations.push(`File budget exceeded: ${list.length} > ${maxFiles}`);
  }
  if (totalLines > maxLines) {
    violations.push(`Line budget exceeded: ${totalLines} > ${maxLines}`);
  }

  return { allowed: violations.length === 0, violations, totalLines };
}

export function assertUnweakenedGate(sonarAfter, { allowLocalFallback = false } = {}) {
  const status = sonarAfter?.status || 'UNKNOWN';
  if (status === 'OK') return { ok: true, reason: 'SONAR_OK' };
  if (allowLocalFallback && status === 'LOCAL_GATE_OK') {
    return { ok: true, reason: 'LOCAL_FALLBACK_ONLY' };
  }
  const failed = Array.isArray(sonarAfter?.failedConditions) ? sonarAfter.failedConditions : [];
  return {
    ok: false,
    reason: `GATE_BLOCKED:${status}`,
    failedCount: failed.length
  };
}

export function scanTextForSecrets(content = '') {
  const hits = [];
  for (const rx of SECRET_PATTERNS) {
    if (rx.test(content)) hits.push(rx.source.slice(0, 28));
  }
  return hits;
}

export function auditRunsDirectory(runsDir) {
  if (!fs.existsSync(runsDir)) return { ok: true, findings: [] };
  const findings = [];
  for (const entry of fs.readdirSync(runsDir)) {
    if (IGNORED_AUDIT_FILES.has(entry) || entry.endsWith('.example')) continue;
    const full = path.join(runsDir, entry);
    if (!fs.statSync(full).isFile()) continue;
    const text = fs.readFileSync(full, 'utf8');
    const hits = scanTextForSecrets(text);
    if (hits.length) findings.push({ file: entry, hits });
  }
  return { ok: findings.length === 0, findings };
}
