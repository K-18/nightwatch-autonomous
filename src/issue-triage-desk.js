import fs from 'node:fs';
import path from 'node:path';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'when', 'have', 'into',
  'your', 'after', 'before', 'about', 'there', 'their', 'should', 'would', 'could'
]);

const LABEL_RULES = [
  ['security', ['xss', 'csrf', 'token', 'hmac', 'rbac', 'secret', 'traversal', 'injection', 'cve', 'auth']],
  ['bug', ['crash', 'error', 'exception', 'broken', 'fails', 'failing', 'sigkill', 'deadlock', 'timeout']],
  ['flaky-test', ['flaky', 'intermittent', 'jitter', 'random', 'race']],
  ['performance', ['slow', 'latency', 'memory', 'leak', 'cpu', 'backtracking']],
  ['docs', ['readme', 'docs', 'documentation', 'typo', 'broken link']],
  ['infra', ['docker', 'compose', 'kubernetes', 'k8s', 'terraform', 'workflow', 'ci', 'port']],
  ['dependency', ['package', 'npm', 'dependency', 'upgrade', 'outdated', 'lockfile']]
];

function isWordChar(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch === '-' || ch === '_';
}

function tokenizeWords(text) {
  const lower = String(text || '').toLowerCase();
  const words = [];
  let cur = '';
  for (const ch of lower) {
    if (isWordChar(ch)) {
      cur += ch;
    } else if (cur.length >= 3) {
      if (!STOPWORDS.has(cur)) words.push(cur);
      cur = '';
    } else {
      cur = '';
    }
  }
  if (cur.length >= 3 && !STOPWORDS.has(cur)) words.push(cur);
  return words;
}

function buildFeatureSet(text) {
  const words = tokenizeWords(text);
  const features = new Set(words);
  for (let i = 0; i + 1 < words.length; i += 1) {
    features.add(`${words[i]}_${words[i + 1]}`);
  }
  return features;
}

function computeJaccard(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const item of setA) {
    if (setB.has(item)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union === 0 ? 0 : Number((inter / union).toFixed(3));
}

function inferLabels(combinedText) {
  const lower = combinedText.toLowerCase();
  const labels = [];
  for (const [label, keywords] of LABEL_RULES) {
    if (keywords.some((kw) => lower.includes(kw))) labels.push(label);
  }
  return labels.length > 0 ? labels : ['triage'];
}

function readPackageScripts(repoRoot) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    return new Set(Object.keys(pkg.scripts || {}));
  } catch {
    return new Set();
  }
}

function cleanPathToken(raw) {
  let token = String(raw || '').trim();
  while (token.length > 0 && '([`"\''.includes(token[0])) token = token.slice(1);
  while (token.length > 0 && '.,:;)]`"\''.includes(token[token.length - 1])) token = token.slice(0, -1);
  return token.replaceAll('\\', '/');
}

function extractVerifiedFiles(repoRoot, text) {
  const rootAbs = path.resolve(repoRoot);
  const found = new Set();
  for (const part of String(text || '').split(/\s+/)) {
    const candidate = cleanPathToken(part);
    if (!candidate.includes('/') || !candidate.includes('.') || candidate.includes('..')) continue;
    const resolved = path.resolve(rootAbs, candidate);
    if (resolved.startsWith(rootAbs + path.sep) && fs.existsSync(resolved)) {
      found.add(candidate);
    }
  }
  return [...found].slice(0, 8);
}

function extractSafeRepro(text, scripts, localizedFiles) {
  const lower = String(text || '');
  const idx = lower.indexOf('npm run ');
  if (idx !== -1) {
    const scriptName = lower.slice(idx + 8).split(/\s+/)[0].replaceAll('`', '');
    if (scripts.has(scriptName)) return `npm run ${scriptName}`;
  }
  const testFile = localizedFiles.find((f) => f.startsWith('test/') && f.endsWith('.test.mjs'));
  if (testFile) return `node --test ${testFile}`;
  return null;
}

function findDuplicateMatch(features, seen) {
  let best = null;
  for (const prev of seen) {
    const sim = computeJaccard(features, prev.features);
    if (sim >= 0.42 && (!best || sim > best.similarity)) {
      best = { duplicateOf: prev.id, similarity: sim };
    }
  }
  return best;
}

function loadInboxIssues(repoRoot, customIssues) {
  if (Array.isArray(customIssues)) return customIssues;
  try {
    const inboxPath = path.join(repoRoot, '.nightwatch-state', 'issues-inbox.json');
    if (!fs.existsSync(inboxPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(inboxPath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function triageGitHubIssues(repoRoot, customIssues = null) {
  const rawIssues = loadInboxIssues(repoRoot, customIssues);
  const scripts = readPackageScripts(repoRoot);
  const seen = [];
  const triaged = [];
  let duplicatesFound = 0;
  let simpleFixCount = 0;

  for (let i = 0; i < rawIssues.length; i += 1) {
    const item = rawIssues[i] || {};
    const id = item.id ?? item.number ?? (i + 1);
    const title = String(item.title || 'Untitled issue').slice(0, 140);
    const body = String(item.body || '').slice(0, 2000);
    const combined = `${title}\n${body}`;
    const features = buildFeatureSet(combined);
    const labels = inferLabels(combined);
    const localizedFiles = extractVerifiedFiles(repoRoot, combined);
    const reproCommand = extractSafeRepro(combined, scripts, localizedFiles);
    const dup = findDuplicateMatch(features, seen);

    if (dup) {
      duplicatesFound += 1;
      labels.push('duplicate');
    } else {
      seen.push({ id, features });
    }

    const simpleFixEligible = !dup && localizedFiles.length > 0 && localizedFiles.length <= 2 && !labels.includes('security');
    if (simpleFixEligible) {
      simpleFixCount += 1;
      labels.push('tirion-autofix-candidate');
    }

    triaged.push({
      id,
      title,
      labels: [...new Set(labels)],
      duplicateOf: dup ? dup.duplicateOf : null,
      duplicateSimilarity: dup ? dup.similarity : 0,
      localizedFiles,
      reproCommand,
      simpleFixEligible,
      tirionPlan: simpleFixEligible
        ? `Open isolated worktree for issue #${id}, patch ${localizedFiles.join(', ')}, verify with ${reproCommand || 'npm test'}.`
        : 'Requires human triage or broader architectural scoping.'
    });
  }

  return {
    ok: true,
    issueCount: triaged.length,
    duplicatesFound,
    simpleFixCount,
    issues: triaged.slice(0, 25),
    tirionBrief: triaged.length === 0
      ? 'Issue inbox clean (0 open un-triaged issues).'
      : `Triaged ${triaged.length} issue(s): ${duplicatesFound} duplicate(s), ${simpleFixCount} Tirion auto-fix candidate(s).`
  };
}