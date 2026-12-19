import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyMultiFilePatch } from '../src/multi-file-patcher.js';

const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-real-repo-'));
const gitCandidates = process.platform === 'win32'
  ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe']
  : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
const GIT_BIN = gitCandidates.find((b) => fs.existsSync(b));
if (!GIT_BIN) throw new Error('Fixed git binary not found');
const git = (...args) => execFileSync(GIT_BIN, args, { cwd: tmpRepo, encoding: 'utf8' }).trim();

try {
  // Initialize a real multi-file Node repo with 2 coordinated cross-file bugs + failing test suite
  git('init');
  git('config', 'user.email', 'nightwatch@local');
  git('config', 'user.name', 'NightWatch Autonomous');

  fs.mkdirSync(path.join(tmpRepo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(tmpRepo, 'test'), { recursive: true });

  fs.writeFileSync(path.join(tmpRepo, 'package.json'), JSON.stringify({
    name: 'real-target-service',
    type: 'module',
    scripts: { test: 'node --test test/pricing.test.js' }
  }, null, 2));

  // Bug 1 (src/sort.js): SonarQube javascript:S2871 — numeric sort without comparator
  fs.writeFileSync(path.join(tmpRepo, 'src/sort.js'), `export function sortPrices(prices) {
  return [...prices].sort();
}
`);

  // Bug 2 (src/invoice.js): Cross-file consumer bug — wrong tax multiplier (1 + rate instead of rate) + depends on sortPrices
  fs.writeFileSync(path.join(tmpRepo, 'src/invoice.js'), `import { sortPrices } from './sort.js';

export function summarizeInvoice(prices, taxRate = 0.1) {
  const ordered = sortPrices(prices);
  const subtotal = ordered.reduce((sum, n) => sum + n, 0);
  const tax = Number((subtotal * (1 + taxRate)).toFixed(2));
  return { ordered, subtotal, tax, total: Number((subtotal + tax).toFixed(2)) };
}
`);

  fs.writeFileSync(path.join(tmpRepo, 'test/pricing.test.js'), `import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeInvoice } from '../src/invoice.js';

test('summarizeInvoice sorts numerically and computes tax accurately', () => {
  const res = summarizeInvoice([100, 20, 5], 0.1);
  assert.deepEqual(res.ordered, [5, 20, 100]);
  assert.equal(res.subtotal, 125);
  assert.equal(res.tax, 12.5);
  assert.equal(res.total, 137.5);
});
`);

  git('add', '-A');
  git('commit', '-m', 'chore: initial real repo with cross-file bugs');

  // Deliberately dirty the main working tree to prove worktree isolation never skips
  fs.writeFileSync(path.join(tmpRepo, 'src/invoice.js'), fs.readFileSync(path.join(tmpRepo, 'src/invoice.js'), 'utf8') + '\n// uncommitted local dev note\n');

  const beforeTest = spawnSync(process.execPath, ['--test', 'test/pricing.test.js'], { cwd: tmpRepo, encoding: 'utf8' });
  console.log(`[BEFORE] npm test exit=${beforeTest.status} (expected non-zero) | main tree dirty=true`);

  // Run live atomic multi-file repair across BOTH src/sort.js and src/invoice.js
  const result = applyMultiFilePatch({
    repoDir: tmpRepo,
    branchName: 'nightwatch/fix-multifile-pricing',
    commitMessage: 'fix(tirion): resolve S2871 numeric sort and cross-file invoice tax calculation',
    testCmd: 'npm test',
    edits: [
      {
        file: 'src/sort.js',
        find: 'return [...prices].sort();',
        replace: 'return [...prices].sort((a, b) => a - b);'
      },
      {
        file: 'src/invoice.js',
        find: 'const tax = Number((subtotal * (1 + taxRate)).toFixed(2));',
        replace: 'const tax = Number((subtotal * taxRate).toFixed(2));'
      }
    ]
  });

  console.log('[AFTER] Multi-file repair result:', JSON.stringify(result, null, 2));
  if (!result.ok || result.filesChanged !== 2) {
    throw new Error('Multi-file live repair failed verification');
  }
  console.log(`PASS: Fixed ${result.filesChanged} files atomically in isolated worktree -> branch ${result.branchName} (${result.commitSha})`);
} finally {
  fs.rmSync(tmpRepo, { recursive: true, force: true });
}