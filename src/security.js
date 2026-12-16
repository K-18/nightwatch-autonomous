import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep, normalize } from 'node:path';

const REDACTION_PATTERNS = [
  /((?:Bearer|Basic|token)\s+)[A-Za-z0-9._~+/-]+=*/gi,
  /((?:authorization|x-api-key|api-key|secret-key|private-key|access-token)\s*[:=]\s*['"]?)[^\s'",;]+(['"]?)/gi,
  /((?:API_KEY|APIKEY|SECRET|PASSWORD|TOKEN|AUTH_TOKEN|GEMINI_API_KEY|SONAR_TOKEN)\s*=\s*['"]?)[^\s'",;]+(['"]?)/gi
];

const BYPASS_PATTERNS = [
  { name: 'NOSONAR', regex: /NOSONAR/ },
  { name: 'eslint-disable', regex: /eslint-disable/ },
  { name: '.skip(', regex: /\.skip\s*\(/ },
  { name: 'process.exit(0)', regex: /process\.exit\s*\(\s*0\s*\)/ }
];

/**
 * Scrubs API keys, Bearer tokens, and auth headers from logs and reports.
 * Uses safe, non-backtracking linear patterns.
 * @param {unknown} input
 * @returns {string}
 */
export function redactSecrets(input) {
  if (input === null || input === undefined) {
    return '';
  }
  let result = typeof input === 'string' ? input : String(input);
  for (const pattern of REDACTION_PATTERNS) {
    result = result.replace(pattern, '$1[REDACTED]$2');
  }
  return result;
}

/**
 * Resolves real/normalized paths and prevents path traversal outside baseDir.
 * @param {string} baseDir
 * @param {string} targetPath
 * @returns {string}
 */
export function assertSafePath(baseDir, targetPath) {
  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(resolvedBase, targetPath);
  const rel = relative(resolvedBase, resolvedTarget);

  const escapes = rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel);
  if (escapes) {
    const error = new Error(`Path traversal detected: "${targetPath}" escapes "${baseDir}"`);
    error.code = 'ERR_PATH_TRAVERSAL';
    throw error;
  }
  return resolvedTarget;
}

/**
 * Checks file content for prohibited bypass annotations.
 * @param {string} filePath
 * @param {string} content
 */
function checkBypassAnnotations(filePath, content) {
  for (const { name, regex } of BYPASS_PATTERNS) {
    if (regex.test(content)) {
      const error = new Error(`Tampering detected in "${filePath}": contains prohibited bypass annotation "${name}"`);
      error.code = 'TEST_SEAL_TAMPERED';
      throw error;
    }
  }
}

/**
 * Computes SHA-256 hashes of protected test/config files and detects tampering or bypass annotations.
 * @param {string[]} filePaths
 * @returns {{ seal: string, files: Record<string, string> }}
 */
export function computeTestSeal(filePaths) {
  const files = {};
  const sortedPaths = [...filePaths].sort((a, b) => a.localeCompare(b));

  for (const filePath of sortedPaths) {
    const content = readFileSync(filePath, 'utf8');
    checkBypassAnnotations(filePath, content);
    const hash = createHash('sha256').update(content).digest('hex');
    files[filePath] = hash;
  }

  const sealHasher = createHash('sha256');
  for (const filePath of sortedPaths) {
    sealHasher.update(`${filePath}:${files[filePath]}\n`);
  }
  const seal = sealHasher.digest('hex');

  return { seal, files };
}

/**
 * Extracts touched files from unified diff text.
 * @param {string[]} lines
 * @returns {string[]}
 */
function extractDiffFiles(lines) {
  const files = new Set();
  for (const line of lines) {
    if (line.startsWith('+++ b/')) {
      const pathPart = line.slice(6).trim();
      if (pathPart && pathPart !== '/dev/null') {
        files.add(normalize(pathPart));
      }
    } else if (line.startsWith('--- a/')) {
      const pathPart = line.slice(6).trim();
      if (pathPart && pathPart !== '/dev/null') {
        files.add(normalize(pathPart));
      }
    }
  }
  return [...files];
}

/**
 * Counts modified lines in a diff (+ and - excluding headers).
 * @param {string[]} lines
 * @returns {number}
 */
function countChangedLines(lines) {
  let count = 0;
  for (const line of lines) {
    const isAddition = line.startsWith('+') && !line.startsWith('+++');
    const isDeletion = line.startsWith('-') && !line.startsWith('---');
    if (isAddition || isDeletion) {
      count += 1;
    }
  }
  return count;
}

/**
 * Checks unified diff budget against allowed files and line churn limits.
 * @param {string} diffText
 * @param {string[]} allowedFiles
 * @param {number} maxChangedLines
 * @returns {{ ok: boolean, status: string, reason?: string, changedFiles: string[], unauthorizedFiles: string[], totalChangedLines: number, maxChangedLines: number }}
 */
export function checkDiffBudget(diffText, allowedFiles, maxChangedLines) {
  const lines = (diffText || '').split(/\r?\n/);
  const changedFiles = extractDiffFiles(lines);
  const totalChangedLines = countChangedLines(lines);

  const normalizedAllowed = new Set(allowedFiles.map(f => normalize(f)));
  const unauthorizedFiles = changedFiles.filter(f => !normalizedAllowed.has(f));

  const hasUnauthorizedFiles = unauthorizedFiles.length > 0;
  const exceedsLineBudget = totalChangedLines > maxChangedLines;

  if (hasUnauthorizedFiles || exceedsLineBudget) {
    return {
      ok: false,
      status: 'SCOPE_CREEP_REJECTED',
      reason: 'SCOPE_CREEP_REJECTED',
      changedFiles,
      unauthorizedFiles,
      totalChangedLines,
      maxChangedLines
    };
  }

  return {
    ok: true,
    status: 'ACCEPTED',
    changedFiles,
    unauthorizedFiles: [],
    totalChangedLines,
    maxChangedLines
  };
}
