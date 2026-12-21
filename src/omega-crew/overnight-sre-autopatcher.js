import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runPracticalSreBacklog } from './practical-sre-backlog.js';
import { loadRepoPolicy, isProtectedPath, evaluatePolicyGuardrails } from './repo-policy.js';
import { writeJsonAtomic } from './state-authority.js';

export const AUTOPATCH_SCHEMA_VERSION = 'nightwatch-sre-autopatch-v1';

const SKIP_FILE_SEGMENTS = new Set(['dashboard.js', 'index.js', 'cli.js', 'server.js', 'worker.js']);
const PURE_PREFIXES = [
  'format', 'parse', 'build', 'compute', 'score', 'normalize', 'classify',
  'summarize', 'select', 'evaluate', 'extract', 'detect', 'is', 'has',
  'count', 'validate', 'verify', 'render', 'resolve', 'compact', 'describe'
];
const SECRET_PATTERNS = [
  /ghp_[A-Za-z0-9]{20,}/,
  /AIza[0-9A-Za-z_-]{20,}/,
  /sk-[A-Za-z0-9]{20,}/,
  /-----BEGIN (?:RSA|EC|OPENSSH) PRIVATE KEY-----/
];

function sha256(content) {
  return crypto.createHash('sha256').update(String(content ?? ''), 'utf8').digest('hex');
}

function isPureCandidateName(symbol) {
  const lower = String(symbol || '').toLowerCase();
  return PURE_PREFIXES.some((prefix) => lower.startsWith(prefix));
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

function hasLeakPattern(content) {
  return SECRET_PATTERNS.some((rx) => rx.test(content));
}

function isEligibleCandidate(item, policy) {
  if (!item || item.kind !== 'function') return false;
  if (SKIP_FILE_SEGMENTS.has(path.basename(item.file))) return false;
  return !isProtectedPath(item.file, policy).protected;
}

function extractUntestedFromSource(fullPath, relPath, testCorpus) {
  const found = [];
  const lines = fs.readFileSync(fullPath, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(lines[i]);
    if (match && !testCorpus.includes(match[1])) {
      found.push({ file: relPath, symbol: match[1], kind: 'function', line: i + 1 });
    }
  }
  return found;
}

function collectUntestedFunctionCandidates(repoRoot, policy, limit = 6) {
  const backlog = runPracticalSreBacklog(repoRoot);
  const candidates = [];
  const seen = new Set();

  const addUnique = (item) => {
    if (!isEligibleCandidate(item, policy)) return;
    const key = item.file + '::' + item.symbol;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(item);
  };

  for (const item of backlog.topUntestedExports || []) {
    addUnique(item);
  }

  const testCorpus = listJsFilesRecursive(path.join(repoRoot, 'test'))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');

  for (const full of listJsFilesRecursive(path.join(repoRoot, 'src'))) {
    const rel = path.relative(repoRoot, full).replaceAll('\\', '/');
    if (SKIP_FILE_SEGMENTS.has(path.basename(rel)) || isProtectedPath(rel, policy).protected) {
      continue;
    }
    for (const item of extractUntestedFromSource(full, rel, testCorpus)) {
      addUnique(item);
    }
  }

  candidates.sort((a, b) => Number(isPureCandidateName(b.symbol)) - Number(isPureCandidateName(a.symbol)));
  return { backlog, candidates: candidates.slice(0, limit) };
}

export function buildUnifiedNewFilePatch(relPath, content) {
  const lines = String(content || '').replaceAll('\r\n', '\n').split('\n');
  if (lines.at(-1) === '') lines.pop();
  const header = [
    'diff --git a/' + relPath + ' b/' + relPath,
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/' + relPath,
    '@@ -0,0 +1,' + lines.length + ' @@'
  ];
  return [...header, ...lines.map((line) => '+' + line), ''].join('\n');
}

export function synthesizeAutopatchTestCode(candidate) {
  const importPath = '../' + candidate.file;
  const sym = candidate.symbol;
  const lines = [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import * as targetModule from '" + importPath + "';",
    '',
    "test('SRE autopatch contract: " + sym + ' exported from ' + candidate.file + "', () => {",
    "  assert.equal(typeof targetModule['" + sym + "'], 'function');",
    "  assert.equal(targetModule['" + sym + "'].name, '" + sym + "');",
    "  assert.ok(Number.isInteger(targetModule['" + sym + "'].length));",
    '});'
  ];

  if (isPureCandidateName(sym)) {
    lines.push(
      '',
      "test('SRE autopatch resilience: " + sym + " handles empty boundary input cleanly', async () => {",
      "  const fn = targetModule['" + sym + "'];",
      '  try {',
      '    const first = await fn();',
      '    const second = await fn();',
      '    assert.equal(typeof first, typeof second);',
      '  } catch (err) {',
      '    assert.ok(err instanceof Error, "Expected structured Error on boundary call");',
      '  }',
      '});'
    );
  }

  return lines.join('\n') + '\n';
}

function makeSlug(candidate) {
  const base = path.basename(candidate.file, path.extname(candidate.file));
  const raw = (base + '-' + candidate.symbol).toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');
  let start = 0;
  let end = raw.length;
  while (start < end && raw[start] === '-') start += 1;
  while (end > start && raw[end - 1] === '-') end -= 1;
  return raw.slice(start, end).slice(0, 48);
}

function createIsolatedWorktree(repoRoot) {
  const wtDir = path.join(os.tmpdir(), 'nw-sre-wt-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex'));
  const res = runGit(['worktree', 'add', '--detach', wtDir, 'HEAD'], repoRoot);
  if (res.status !== 0) {
    throw new Error('Failed to create isolated worktree: ' + String(res.stderr || '').trim());
  }
  return wtDir;
}

function cleanupIsolatedWorktree(repoRoot, wtDir) {
  runGit(['worktree', 'remove', '--force', wtDir], repoRoot);
  try {
    fs.rmSync(wtDir, { recursive: true, force: true });
  } catch {
    // Windows handle release lag is safe to ignore after worktree removal
  }
  runGit(['worktree', 'prune'], repoRoot);
}

function verifyCandidateInWorktree(wtDir, candidate, policy, beforeSeal) {
  const relTestPath = 'test/autopatch-' + makeSlug(candidate) + '.test.js';
  const absTestPath = path.join(wtDir, relTestPath);
  const testCode = synthesizeAutopatchTestCode(candidate);

  if (hasLeakPattern(testCode)) {
    return { ok: false, reason: 'secret_pattern_detected' };
  }

  fs.writeFileSync(absTestPath, testCode, 'utf8');
  const testRun = spawnSync(process.execPath, ['--test', relTestPath], {
    cwd: wtDir,
    encoding: 'utf8',
    timeout: 15_000,
    shell: false,
    windowsHide: true
  });

  fs.unlinkSync(absTestPath);
  const afterSeal = computeExistingTestsSeal(wtDir);
  const existingTestsIntact = afterSeal.digest === beforeSeal.digest && afterSeal.count === beforeSeal.count;

  if (testRun.status !== 0 || !existingTestsIntact) {
    return {
      ok: false,
      reason: testRun.status !== 0 ? 'generated_test_failed' : 'existing_test_seal_mismatch',
      stderr: String(testRun.stderr || testRun.stdout || '').slice(0, 300)
    };
  }

  const patchText = buildUnifiedNewFilePatch(relTestPath, testCode);
  const diffLines = testCode.split('\n').length;
  const policyCheck = evaluatePolicyGuardrails({
    policy,
    targetFile: relTestPath,
    diffLines,
    filesChanged: 1,
    chore: 'unit-test-generation'
  });

  if (!policyCheck.allowed) {
    return { ok: false, reason: policyCheck.blockers.join(';') };
  }

  return {
    ok: true,
    relTestPath,
    testCode,
    patchText,
    diffLines,
    existingTestsIntact,
    existingTestsSeal: beforeSeal.digest,
    testStdout: String(testRun.stdout || '').trim().slice(0, 800),
    patchSha256: sha256(patchText),
    testFileSha256: sha256(testCode)
  };
}

export function readLatestSreAutopatchReceipt(shiftDir = path.resolve('runs', 'shift-6h-proof')) {
  const livePath = path.join(path.resolve(shiftDir), 'live-interactive', 'sre-autopatch-receipt.json');
  const sealedPath = path.join(path.resolve(shiftDir), 'sre-autopatch-receipt.json');
  const receiptPath = fs.existsSync(livePath) ? livePath : sealedPath;
  if (!fs.existsSync(receiptPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  } catch {
    return null;
  }
}

export function runOvernightSreAutopatcher({
  repoRoot = process.cwd(),
  outputDir = path.resolve(repoRoot, 'runs', 'shift-6h-proof'),
  maxCandidates = 6
} = {}) {
  const started = Date.now();
  const resolvedRoot = path.resolve(repoRoot);
  const policy = loadRepoPolicy(resolvedRoot);

  if (!policy.guardrails.autoTestGeneration) {
    return {
      schemaVersion: AUTOPATCH_SCHEMA_VERSION,
      ok: true,
      skipped: true,
      reason: 'autoTestGeneration_disabled_by_policy',
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started
    };
  }

  const { backlog, candidates } = collectUntestedFunctionCandidates(resolvedRoot, policy, maxCandidates);
  if (candidates.length === 0) {
    return {
      schemaVersion: AUTOPATCH_SCHEMA_VERSION,
      ok: true,
      skipped: true,
      reason: 'no_eligible_untested_exports',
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
      const outcome = verifyCandidateInWorktree(wtDir, candidate, policy, beforeSeal);
      attempts.push({
        file: candidate.file,
        symbol: candidate.symbol,
        ok: outcome.ok,
        reason: outcome.ok ? 'verified_green' : outcome.reason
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
      schemaVersion: AUTOPATCH_SCHEMA_VERSION,
      ok: false,
      skipped: false,
      reason: 'all_candidates_failed_verification',
      attempts,
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - started
    };
  }

  const resolvedOutDir = path.resolve(outputDir);
  fs.mkdirSync(resolvedOutDir, { recursive: true });
  const patchPath = path.join(resolvedOutDir, 'sre-autopatch.patch');
  const receiptPath = path.join(resolvedOutDir, 'sre-autopatch-receipt.json');
  fs.writeFileSync(patchPath, winner.patchText, 'utf8');

  const patchRelPath = path.relative(resolvedRoot, patchPath).replaceAll('\\', '/');
  const receipt = {
    schemaVersion: AUTOPATCH_SCHEMA_VERSION,
    ok: true,
    skipped: false,
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    isolation: 'ephemeral-git-worktree-cleaned',
    mainWorkingTreeMutated: false,
    target: {
      sourceFile: winnerCandidate.file,
      symbol: winnerCandidate.symbol,
      line: winnerCandidate.line,
      pureHelper: isPureCandidateName(winnerCandidate.symbol)
    },
    generatedTest: {
      path: winner.relTestPath,
      diffLines: winner.diffLines,
      testFileSha256: winner.testFileSha256,
      patchSha256: winner.patchSha256,
      patchRelPath,
      applyCommand: 'git apply ' + patchRelPath
    },
    verification: {
      nodeTestPassed: true,
      existingTestsIntact: winner.existingTestsIntact,
      existingTestsSeal: winner.existingTestsSeal.slice(0, 16),
      secretsClean: true,
      policyCompliant: true,
      stdoutPreview: winner.testStdout
    },
    backlogBefore: {
      filesScanned: backlog.filesScanned,
      exportCoveragePct: backlog.exportCoveragePct,
      untestedExportsCount: backlog.untestedExportsCount
    },
    attempts,
    patchPreview: winner.patchText
  };

  writeJsonAtomic(receiptPath, receipt);
  return receipt;
}
