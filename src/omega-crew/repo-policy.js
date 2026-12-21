import fs from 'node:fs';
import path from 'node:path';

export const POLICY_SCHEMA_VERSION = 'nightwatch-policy-v1';

export const DEFAULT_REPO_POLICY = Object.freeze({
  schemaVersion: POLICY_SCHEMA_VERSION,
  team: 'Default Engineering Team',
  protectedPaths: ['package.json', 'package-lock.json', '.github/workflows/**'],
  allowedChores: ['sonar-remediation', 'unit-test-generation', 'security-secrets-gate', 'invariant-fuzzing'],
  guardrails: {
    maxDiffLines: 220,
    maxFilesPerPatch: 4,
    requireTestSeal: true,
    requireCleanSecrets: true,
    autoTestGeneration: true
  },
  quietHoursUtc: {
    enabled: false,
    startHour: 0,
    endHour: 6
  }
});

export function normalizePolicyPath(inputPath) {
  const clean = String(inputPath || '').trim().replaceAll('\\', '/');
  return clean.startsWith('./') ? clean.slice(2) : clean;
}

export function matchesPolicyPattern(filePath, pattern) {
  const rel = normalizePolicyPath(filePath);
  const pat = normalizePolicyPath(pattern);
  if (!rel || !pat) return false;
  if (rel === pat) return true;
  if (pat.endsWith('/**')) {
    const prefix = pat.slice(0, -3);
    return rel === prefix || rel.startsWith(prefix + '/');
  }
  if (pat.startsWith('**/')) {
    const suffix = pat.slice(3);
    return rel === suffix || rel.endsWith('/' + suffix);
  }
  const starIdx = pat.indexOf('*');
  if (starIdx !== -1 && pat.indexOf('*', starIdx + 1) === -1) {
    const left = pat.slice(0, starIdx);
    const right = pat.slice(starIdx + 1);
    return rel.length >= left.length + right.length && rel.startsWith(left) && rel.endsWith(right);
  }
  return false;
}

export function loadRepoPolicy(repoRoot = process.cwd()) {
  const policyPath = path.join(path.resolve(repoRoot), '.nightwatch.json');
  if (!fs.existsSync(policyPath)) {
    return {
      ...DEFAULT_REPO_POLICY,
      guardrails: { ...DEFAULT_REPO_POLICY.guardrails },
      quietHoursUtc: { ...DEFAULT_REPO_POLICY.quietHoursUtc },
      loadedFromFile: false,
      policyPath
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(policyPath, 'utf8'));
    return {
      schemaVersion: String(parsed.schemaVersion || POLICY_SCHEMA_VERSION),
      team: String(parsed.team || DEFAULT_REPO_POLICY.team),
      protectedPaths: Array.isArray(parsed.protectedPaths) ? parsed.protectedPaths.map(String) : [...DEFAULT_REPO_POLICY.protectedPaths],
      allowedChores: Array.isArray(parsed.allowedChores) ? parsed.allowedChores.map(String) : [...DEFAULT_REPO_POLICY.allowedChores],
      guardrails: { ...DEFAULT_REPO_POLICY.guardrails, ...(parsed.guardrails || {}) },
      quietHoursUtc: { ...DEFAULT_REPO_POLICY.quietHoursUtc, ...(parsed.quietHoursUtc || {}) },
      loadedFromFile: true,
      policyPath
    };
  } catch {
    return {
      ...DEFAULT_REPO_POLICY,
      guardrails: { ...DEFAULT_REPO_POLICY.guardrails },
      quietHoursUtc: { ...DEFAULT_REPO_POLICY.quietHoursUtc },
      loadedFromFile: false,
      parseError: true,
      policyPath
    };
  }
}

export function isProtectedPath(filePath, policy = DEFAULT_REPO_POLICY) {
  const patterns = Array.isArray(policy?.protectedPaths) ? policy.protectedPaths : [];
  for (const pat of patterns) {
    if (matchesPolicyPattern(filePath, pat)) {
      return { protected: true, matchedPattern: pat };
    }
  }
  return { protected: false, matchedPattern: null };
}

export function evaluatePolicyGuardrails({
  policy = DEFAULT_REPO_POLICY,
  targetFile = '',
  diffLines = 0,
  filesChanged = 1,
  chore = 'sonar-remediation'
} = {}) {
  const blockers = [];
  const normFile = normalizePolicyPath(targetFile);
  const guardrails = policy?.guardrails || DEFAULT_REPO_POLICY.guardrails;

  if (normFile && normFile !== 'none') {
    const prot = isProtectedPath(normFile, policy);
    if (prot.protected) {
      blockers.push('policy:protected_path:' + normFile + '(' + prot.matchedPattern + ')');
    }
  }
  if (Number(diffLines) > Number(guardrails.maxDiffLines || 220)) {
    blockers.push('policy:diff_budget_exceeded:' + diffLines + '>' + guardrails.maxDiffLines);
  }
  if (Number(filesChanged) > Number(guardrails.maxFilesPerPatch || 4)) {
    blockers.push('policy:file_budget_exceeded:' + filesChanged + '>' + guardrails.maxFilesPerPatch);
  }
  const allowed = Array.isArray(policy?.allowedChores) ? policy.allowedChores : [];
  if (allowed.length > 0 && chore && !allowed.includes(chore)) {
    blockers.push('policy:chore_disallowed:' + chore);
  }

  return {
    allowed: blockers.length === 0,
    blockers,
    targetFile: normFile || 'none',
    chore,
    policySchema: String(policy?.schemaVersion || POLICY_SCHEMA_VERSION)
  };
}

export function summarizeRepoPolicy(repoRoot = process.cwd()) {
  const p = loadRepoPolicy(repoRoot);
  return {
    schemaVersion: p.schemaVersion,
    loadedFromFile: Boolean(p.loadedFromFile),
    team: p.team,
    protectedPathsCount: p.protectedPaths.length,
    maxDiffLines: p.guardrails.maxDiffLines,
    maxFilesPerPatch: p.guardrails.maxFilesPerPatch,
    autoTestGeneration: Boolean(p.guardrails.autoTestGeneration)
  };
}
