import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runPracticalSreBacklog } from './practical-sre-backlog.js';
import { loadRepoPolicy, isProtectedPath, evaluatePolicyGuardrails } from './repo-policy.js';
import { writeJsonAtomic } from './state-authority.js';
import { selectTargetedTests } from '../targeted-test-runner.js';

export const COMPLEXITY_AUTOPATCH_SCHEMA = 'nightwatch-sre-complexity-autopatch-v1';

const SKIP_FILES = new Set(['dashboard.js', 'index.js', 'cli.js', 'server.js', 'worker.js']);
const BRANCH_TOKENS = ['if (', 'else if', 'for (', 'while (', 'switch (', 'catch (', ' && ', ' || ', ' ? '];
const JS_KEYWORDS = new Set([
  'true', 'false', 'null', 'undefined', 'NaN', 'Infinity', 'typeof', 'instanceof',
  'void', 'new', 'in', 'of', 'return', 'Math', 'Number', 'String', 'Boolean', 'Array',
  'Object', 'JSON', 'Date', 'RegExp', 'Error', 'Set', 'Map', 'Buffer', 'process',
  'globalThis', 'console', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'BigInt'
]);

function sha256(content) {
  return crypto.createHash('sha256').update(String(content ?? ''), 'utf8').digest('hex');
}

function resolveGitBinary() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git'];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'git';
}

function runGit(args, cwd) {
  return spawnSync(resolveGitBinary(), args, {
    cwd,
    encoding: 'utf8',
    timeout: 20_000,
    shell: false,
    windowsHide: true
  });
}

function listJsFilesRecursive(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listJsFilesRecursive(full));
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      out.push(full);
    }
  }
  return out;
}

function computeExistingTestsSeal(worktreeDir) {
  const files = listJsFilesRecursive(path.join(worktreeDir, 'test'));
  const hash = crypto.createHash('sha256');
  for (const full of files) {
    const rel = path.relative(worktreeDir, full).replaceAll('\\', '/');
    hash.update(rel + ':' + sha256(fs.readFileSync(full, 'utf8')) + '\n');
  }
  return { count: files.length, digest: hash.digest('hex') };
}

export function scoreFunctionComplexity(lines, startIdx) {
  let depth = 0;
  let seenOpen = false;
  let complexity = 1;
  const maxLines = Math.min(lines.length, startIdx + 120);
  for (let i = startIdx; i < maxLines; i += 1) {
    const line = lines[i];
    for (const tok of BRANCH_TOKENS) {
      if (line.includes(tok)) {
        complexity += 1 + Math.max(0, depth - 1);
      }
    }
    for (const ch of line) {
      if (ch === '{') {
        depth += 1;
        seenOpen = true;
      } else if (ch === '}') {
        depth = Math.max(0, depth - 1);
      }
    }
    if (seenOpen && depth === 0) break;
  }
  return complexity;
}

function findFunctionBounds(lines, startIdx) {
  let depth = 0;
  let seenOpen = false;
  const maxLines = Math.min(lines.length, startIdx + 160);
  for (let i = startIdx; i < maxLines; i += 1) {
    for (const ch of lines[i]) {
      if (ch === '{') {
        depth += 1;
        seenOpen = true;
      } else if (ch === '}') {
        depth = Math.max(0, depth - 1);
      }
    }
    if (seenOpen && depth === 0) return i;
  }
  return Math.min(lines.length - 1, startIdx + 80);
}

function stripQuotedLiterals(expr) {
  let out = '';
  let quote = null;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i];
    if (quote) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ' ';
      continue;
    }
    out += ch;
  }
  return out;
}

function isSafePureCondition(expr) {
  const trimmed = String(expr || '').trim();
  if (!trimmed || (!trimmed.includes(' && ') && !trimmed.includes(' || '))) return false;
  if (trimmed.includes('await ') || trimmed.includes('=>') || trimmed.includes('++') || trimmed.includes('--')) return false;
  const stripped = stripQuotedLiterals(trimmed);
  if (/(?<![=!<>])=(?!=)/.test(stripped)) return false;
  if (stripped.includes('/') && /\/[^/\s]+\/[gimsuy]*/.test(stripped)) return false;
  return true;
}

function extractFreeIdentifiers(expr) {
  const cleaned = stripQuotedLiterals(expr);
  const found = [];
  const seen = new Set();
  const rx = /[A-Za-z_$][A-Za-z0-9_$]*/g;
  let match;
  while ((match = rx.exec(cleaned)) !== null) {
    const name = match[0];
    const prevIdx = match.index - 1;
    const prevCh = prevIdx >= 0 ? cleaned[prevIdx] : '';
    const nextCh = cleaned[match.index + name.length] || '';
    if (prevCh === '.' || nextCh === ':') continue;
    if (JS_KEYWORDS.has(name) || seen.has(name)) continue;
    seen.add(name);
    found.push(name);
  }
  return found;
}

function collectDeclaredLocals(lines, fnStart, lineIdx) {
  const declared = new Set();
  const sigText = lines.slice(fnStart, Math.min(fnStart + 12, lineIdx + 1)).join(' ');
  const paramStart = sigText.indexOf('(');
  const paramEnd = sigText.indexOf(')', paramStart + 1);
  if (paramStart !== -1 && paramEnd !== -1) {
    const paramBlock = sigText.slice(paramStart + 1, paramEnd);
    const rx = /[A-Za-z_$][A-Za-z0-9_$]*/g;
    let m;
    while ((m = rx.exec(paramBlock)) !== null) {
      if (!JS_KEYWORDS.has(m[0])) declared.add(m[0]);
    }
  }
  for (let i = fnStart + 1; i < lineIdx; i += 1) {
    const decl = /\b(?:const|let|var)\s+(?:\{([^}]+)\}|\[([^\]]+)\]|([A-Za-z_$][A-Za-z0-9_$]*))/.exec(lines[i]);
    if (!decl) continue;
    const group = decl[1] || decl[2] || decl[3] || '';
    const rx = /[A-Za-z_$][A-Za-z0-9_$]*/g;
    let m;
    while ((m = rx.exec(group)) !== null) {
      if (!JS_KEYWORDS.has(m[0])) declared.add(m[0]);
    }
  }
  return declared;
}

function capitalize(name) {
  const s = String(name || 'Fn');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function parseSingleLineIf(line) {
  const match = /^([ \t]*)if \((.+)\)( \{| return .+)$/.exec(line);
  if (!match) return null;
  const [, indent, cond, tail] = match;
  let balance = 0;
  for (const ch of cond) {
    if (ch === '(') balance += 1;
    else if (ch === ')') balance -= 1;
    if (balance < 0) return null;
  }
  if (balance !== 0) return null;
  return { indent, cond, tail };
}

export function extractComplexityGuardHelpers(sourceText, symbolName, startLineOneBased, maxExtractions = 3) {
  const lines = String(sourceText || '').replaceAll('\r\n', '\n').split('\n');
  const fnStart = Math.max(0, Number(startLineOneBased || 1) - 1);
  if (!lines[fnStart] || !lines[fnStart].includes('function ' + symbolName)) {
    return { changed: false, reason: 'function_header_mismatch' };
  }

  const beforeComplexity = scoreFunctionComplexity(lines, fnStart);
  const fnEnd = findFunctionBounds(lines, fnStart);
  const helpers = [];
  const nextLines = [...lines];

  for (let i = fnStart + 1; i <= fnEnd && helpers.length < maxExtractions; i += 1) {
    const parsed = parseSingleLineIf(nextLines[i]);
    if (!parsed || !isSafePureCondition(parsed.cond)) continue;
    const freeIds = extractFreeIdentifiers(parsed.cond);
    if (freeIds.length === 0 || freeIds.length > 5) continue;
    const locals = collectDeclaredLocals(lines, fnStart, i);
    if (!freeIds.every((id) => locals.has(id))) continue;

    const helperName = 'matches' + capitalize(symbolName) + 'Guard' + (helpers.length + 1);
    if (sourceText.includes(helperName)) continue;

    const paramList = freeIds.join(', ');
    helpers.push(
      'function ' + helperName + '(' + paramList + ') {',
      '  return Boolean(' + parsed.cond + ');',
      '}',
      ''
    );
    nextLines[i] = parsed.indent + 'if (' + helperName + '(' + paramList + '))' + parsed.tail;
  }

  if (helpers.length === 0) {
    return { changed: false, reason: 'no_safe_compound_guards_found' };
  }

  nextLines.splice(fnStart, 0, ...helpers);
  const newFnStart = fnStart + helpers.length;
  const afterComplexity = scoreFunctionComplexity(nextLines, newFnStart);

  if (afterComplexity >= beforeComplexity) {
    return { changed: false, reason: 'complexity_not_reduced' };
  }

  return {
    changed: true,
    refactoredSource: nextLines.join('\n'),
    extractedCount: helpers.length / 4,
    beforeComplexity,
    afterComplexity,
    complexityDelta: beforeComplexity - afterComplexity
  };
}

function createIsolatedWorktree(repoRoot) {
  const wtDir = path.join(os.tmpdir(), 'nw-comp-wt-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex'));
  const res = runGit(['worktree', 'add', '--detach', wtDir, 'HEAD'], repoRoot);
  if (res.status !== 0) {
    throw new Error('Failed to create worktree: ' + String(res.stderr || '').trim());
  }
  return wtDir;
}

function cleanupIsolatedWorktree(repoRoot, wtDir) {
  runGit(['worktree', 'remove', '--force', wtDir], repoRoot);
  try {
    fs.rmSync(wtDir, { recursive: true, force: true });
  } catch {
    // Ignore Windows cleanup race
  }
  runGit(['worktree', 'prune'], repoRoot);
}

function verifyComplexityCandidate(wtDir, candidate, policy, beforeSeal) {
  const absFile = path.join(wtDir, candidate.file);
  if (!fs.existsSync(absFile)) return { ok: false, reason: 'source_file_missing' };

  const original = fs.readFileSync(absFile, 'utf8');
  const refactor = extractComplexityGuardHelpers(original, candidate.symbol, candidate.line, 3);
  if (!refactor.changed) {
    return { ok: false, reason: refactor.reason };
  }

  fs.writeFileSync(absFile, refactor.refactoredSource, 'utf8');
  const syntaxCheck = spawnSync(process.execPath, ['--check', candidate.file], {
    cwd: wtDir,
    encoding: 'utf8',
    timeout: 10_000,
    shell: false,
    windowsHide: true
  });
  if (syntaxCheck.status !== 0) {
    fs.writeFileSync(absFile, original, 'utf8');
    return { ok: false, reason: 'syntax_check_failed' };
  }

  const targeted = selectTargetedTests(wtDir, [candidate.file]);
  const testArgs = targeted.length > 0 ? ['--test', ...targeted.slice(0, 6)] : ['--test', 'test/omega-crew.test.js'];
  const testRun = spawnSync(process.execPath, testArgs, {
    cwd: wtDir,
    encoding: 'utf8',
    timeout: 30_000,
    shell: false,
    windowsHide: true
  });

  const afterSeal = computeExistingTestsSeal(wtDir);
  const existingTestsIntact = afterSeal.digest === beforeSeal.digest && afterSeal.count === beforeSeal.count;

  const diffRes = runGit(['diff', '--', candidate.file], wtDir);
  const patchText = String(diffRes.stdout || '');
  fs.writeFileSync(absFile, original, 'utf8');

  if (testRun.status !== 0 || !existingTestsIntact || !patchText.trim()) {
    return {
      ok: false,
      reason: testRun.status !== 0 ? 'targeted_tests_failed' : 'seal_or_diff_failed'
    };
  }

  const diffLines = patchText.split('\n').filter((l) => l.startsWith('+') || l.startsWith('-')).length;
  const policyCheck = evaluatePolicyGuardrails({
    policy,
    targetFile: candidate.file,
    diffLines,
    filesChanged: 1,
    chore: 'sonar-remediation'
  });
  if (!policyCheck.allowed) {
    return { ok: false, reason: policyCheck.blockers.join(';') };
  }

  return {
    ok: true,
    patchText,
    diffLines,
    beforeComplexity: refactor.beforeComplexity,
    afterComplexity: refactor.afterComplexity,
    complexityDelta: refactor.complexityDelta,
    extractedHelpersCount: refactor.extractedCount,
    targetedTestsRun: testArgs.slice(1),
    existingTestsIntact,
    existingTestsSeal: beforeSeal.digest,
    patchSha256: sha256(patchText)
  };
}

function collectComplexityCandidates(repoRoot, policy, limit = 10) {
  const backlog = runPracticalSreBacklog(repoRoot);
  const eligible = [];
  const seen = new Set();

  const tryPush = (item) => {
    if (!item || !item.file || !item.symbol) return;
    if (SKIP_FILES.has(path.basename(item.file))) return;
    if (isProtectedPath(item.file, policy).protected) return;
    const key = item.file + '::' + item.symbol;
    if (seen.has(key)) return;
    seen.add(key);
    eligible.push(item);
  };

  for (const w of backlog.topComplexityWarnings || []) {
    tryPush(w);
  }

  // Fallback scan across src/ so we always have enough non-protected candidates
  for (const full of listJsFilesRecursive(path.join(repoRoot, 'src'))) {
    const rel = path.relative(repoRoot, full).replaceAll('\\', '/');
    if (SKIP_FILES.has(path.basename(rel)) || isProtectedPath(rel, policy).protected) continue;
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const m = /^export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(lines[i].trim());
      if (!m) continue;
      const score = scoreFunctionComplexity(lines, i);
      if (score >= 8) {
        tryPush({ file: rel, symbol: m[1], line: i + 1, estimatedComplexity: score });
      }
    }
  }

  eligible.sort((a, b) => (b.estimatedComplexity || 0) - (a.estimatedComplexity || 0));
  return { backlog, candidates: eligible.slice(0, limit) };
}

export function readLatestSreComplexityReceipt(shiftDir = path.resolve('runs', 'shift-6h-proof')) {
  const livePath = path.join(path.resolve(shiftDir), 'live-interactive', 'sre-complexity-receipt.json');
  const sealedPath = path.join(path.resolve(shiftDir), 'sre-complexity-receipt.json');
  const chosen = fs.existsSync(livePath) ? livePath : sealedPath;
  if (!fs.existsSync(chosen)) return null;
  try {
    return JSON.parse(fs.readFileSync(chosen, 'utf8'));
  } catch {
    return null;
  }
}

export function runOvernightComplexityAutopatcher({
  repoRoot = process.cwd(),
  outputDir = path.resolve(repoRoot, 'runs', 'shift-6h-proof'),
  maxCandidates = 12
} = {}) {
  const started = Date.now();
  const resolvedRoot = path.resolve(repoRoot);
  const policy = loadRepoPolicy(resolvedRoot);
  const { backlog, candidates } = collectComplexityCandidates(resolvedRoot, policy, maxCandidates);

  if (candidates.length === 0) {
    return {
      schemaVersion: COMPLEXITY_AUTOPATCH_SCHEMA,
      ok: true,
      skipped: true,
      reason: 'no_eligible_complexity_candidates',
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started
    };
  }

  const wtDir = createIsolatedWorktree(resolvedRoot);
  const attempts = [];
  let winner = null;
  let winnerCandidate = null;

  try {
    const beforeSeal = computeExistingTestsSeal(wtDir);
    for (const candidate of candidates) {
      const outcome = verifyComplexityCandidate(wtDir, candidate, policy, beforeSeal);
      attempts.push({
        file: candidate.file,
        symbol: candidate.symbol,
        ok: outcome.ok,
        reason: outcome.ok ? 'verified_complexity_reduced' : outcome.reason
      });
      if (outcome.ok) {
        winner = outcome;
        winnerCandidate = candidate;
        break;
      }
    }
  } finally {
    cleanupIsolatedWorktree(resolvedRoot, wtDir);
  }

  if (!winner || !winnerCandidate) {
    return {
      schemaVersion: COMPLEXITY_AUTOPATCH_SCHEMA,
      ok: false,
      skipped: false,
      reason: 'no_candidate_passed_refactor_verification',
      attempts,
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started
    };
  }

  const resolvedOutDir = path.resolve(outputDir);
  fs.mkdirSync(resolvedOutDir, { recursive: true });
  const patchPath = path.join(resolvedOutDir, 'sre-complexity-refactor.patch');
  const receiptPath = path.join(resolvedOutDir, 'sre-complexity-receipt.json');
  fs.writeFileSync(patchPath, winner.patchText, 'utf8');

  const patchRelPath = path.relative(resolvedRoot, patchPath).replaceAll('\\', '/');
  const receipt = {
    schemaVersion: COMPLEXITY_AUTOPATCH_SCHEMA,
    ok: true,
    skipped: false,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    isolation: 'ephemeral-git-worktree-cleaned',
    mainWorkingTreeMutated: false,
    target: {
      sourceFile: winnerCandidate.file,
      symbol: winnerCandidate.symbol,
      line: winnerCandidate.line
    },
    refactor: {
      rule: 'sonar:S3776',
      beforeComplexity: winner.beforeComplexity,
      afterComplexity: winner.afterComplexity,
      complexityDelta: winner.complexityDelta,
      extractedHelpersCount: winner.extractedHelpersCount,
      diffLines: winner.diffLines,
      patchSha256: winner.patchSha256,
      patchRelPath,
      applyCommand: 'git apply ' + patchRelPath
    },
    verification: {
      syntaxCheckPassed: true,
      targetedTestsPassed: true,
      targetedTestsRun: winner.targetedTestsRun,
      existingTestsIntact: winner.existingTestsIntact,
      existingTestsSeal: winner.existingTestsSeal.slice(0, 16),
      policyCompliant: true
    },
    backlogContext: {
      filesScanned: backlog.filesScanned,
      complexityWarningsCount: backlog.complexityWarningsCount
    },
    attempts,
    patchPreview: winner.patchText
  };

  writeJsonAtomic(receiptPath, receipt);
  return receipt;
}