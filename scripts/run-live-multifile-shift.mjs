import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyMultiFilePatch } from '../src/multi-file-patcher.js';
import { diagnoseAndSynthesizeEdits } from '../src/autonomous-diagnoser.js';
import { executeNativeOmegaRuntime } from '../src/omega-native-engine.js';

const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-real-repo-'));
const gitCandidates = process.platform === 'win32'
  ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe']
  : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
const GIT_BIN = gitCandidates.find((b) => fs.existsSync(b));
if (!GIT_BIN) throw new Error('Fixed git binary not found');
const git = (...args) => execFileSync(GIT_BIN, args, { cwd: tmpRepo, encoding: 'utf8' }).trim();

try {
  // 1. Boot native @future-agi/omega-workflow-graph-provider runtime
  const omegaRuntime = executeNativeOmegaRuntime({ shiftId: 'live-multifile', workspaceDir: tmpRepo });
  console.log(`[OMEGA] Native runtime booted | handlerReady=${omegaRuntime.handlerReady} | bm25Memory=${omegaRuntime.memoryBackendReady}`);

  // 2. Initialize target repo with coordinated cross-file bugs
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

  fs.writeFileSync(path.join(tmpRepo, 'src/sort.js'), `export function sortPrices(prices) {
  return [...prices].sort();
}
`);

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
  git('commit', '-m', 'chore: initial target repo with cross-file bugs');

  // Dirty main working tree to prove isolated worktree bypasses dirty-tree skips
  fs.writeFileSync(path.join(tmpRepo, 'src/invoice.js'), fs.readFileSync(path.join(tmpRepo, 'src/invoice.js'), 'utf8') + '\n// uncommitted dev edit\n');

  const beforeTest = spawnSync(process.execPath, ['--test', 'test/pricing.test.js'], { cwd: tmpRepo, encoding: 'utf8' });
  console.log(`[BEFORE] test exit=${beforeTest.status} | main tree dirty=true`);

  // 3. Autonomous diagnosis (ZERO hardcoded find/replace pairs)
  const diagnosis = await diagnoseAndSynthesizeEdits({
    repoDir: tmpRepo,
    testOutput: (beforeTest.stdout || '') + '\n' + (beforeTest.stderr || '')
  });
  console.log(`[DIAGNOSE] mode=${diagnosis.mode} | findings=${diagnosis.findings.length} | synthesizedEdits=${diagnosis.edits.length}`);

  if (diagnosis.edits.length < 2) {
    throw new Error('Autonomous diagnoser failed to synthesize multi-file edits');
  }

  // 4. Apply synthesized edits atomically in isolated git worktree
  const result = applyMultiFilePatch({
    repoDir: tmpRepo,
    branchName: 'nightwatch/fix-autonomous-multifile',
    commitMessage: 'fix(tirion): autonomous multi-file repair synthesized from failing tests',
    testCmd: `"${process.execPath}" --test test/pricing.test.js`,
    edits: diagnosis.edits
  });

  console.log('[AFTER] Multi-file repair result:', JSON.stringify(result, null, 2));
  if (!result.ok || result.filesChanged !== 2) {
    throw new Error('Autonomous multi-file repair failed verification');
  }
  console.log(`PASS: Autonomously diagnosed & fixed ${result.filesChanged} files in isolated worktree -> ${result.branchName} (${result.commitSha})`);
} finally {
  fs.rmSync(tmpRepo, { recursive: true, force: true });
}