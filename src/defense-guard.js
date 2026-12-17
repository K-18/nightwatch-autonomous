import { isAbsolute, resolve, relative } from 'node:path';

export const DEFAULT_PROTECTED_PATHS = [
  'src/wal.js',
  'src/chaos.js',
  'src/quota-guard.js',
  'src/defense-guard.js',
  '.github/workflows'
];

const DANGEROUS_PATTERNS = [
  /\beval\s*\(/,
  /\bnew\s+Function\s*\(/,
  /\bchild_process\b/,
  /__proto__/
];

const SECRET_TOKEN_RE = /(?:api[_-]?key|secret|token|password)\s*[:=]\s*['"][A-Za-z0-9_\-]{8,}['"]/i;

export function isPathInsideRoot(rootDir, candidateRelPath) {
  const rootAbs = resolve(rootDir);
  const targetAbs = resolve(rootAbs, String(candidateRelPath || ''));
  const rel = relative(rootAbs, targetAbs);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

export function evaluateDefenseGuard({
  rootDir = process.cwd(),
  touchedFiles = [],
  diffText = '',
  protectedPaths = DEFAULT_PROTECTED_PATHS,
  consecutiveFailures = 0,
  failureTripThreshold = 3
}) {
  const reasons = [];
  const normalizedProtected = protectedPaths.map((p) => String(p).replace(/\\/g, '/').replace(/^\.\//, ''));

  for (const rawFile of touchedFiles) {
    const norm = String(rawFile || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (!isPathInsideRoot(rootDir, norm)) {
      reasons.push(`Path escapes workspace boundary: ${rawFile}`);
      continue;
    }
    const hitsProtected = normalizedProtected.some(
      (prot) => norm === prot || norm.startsWith(`${prot}/`)
    );
    if (hitsProtected) {
      reasons.push(`Protected path touched: ${norm}`);
    }
  }

  for (const pat of DANGEROUS_PATTERNS) {
    if (pat.test(diffText)) {
      reasons.push(`Blocked high-risk code pattern in diff: ${pat}`);
    }
  }

  if (SECRET_TOKEN_RE.test(diffText)) {
    reasons.push('Potential hardcoded secret or token detected in diff');
  }

  const circuitTripped = Number(consecutiveFailures) >= Number(failureTripThreshold);
  if (circuitTripped) {
    reasons.push(`Defense circuit breaker tripped after ${consecutiveFailures} consecutive failures`);
  }

  return {
    allowed: reasons.length === 0,
    circuitTripped,
    shouldRollback: reasons.length > 0,
    reasons
  };
}
