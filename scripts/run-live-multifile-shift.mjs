import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runNightwatchOmegaGraph } from '../src/omega-native-engine.js';

const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-real-repo-'));
const gitCandidates = process.platform === 'win32'
  ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe']
  : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
const GIT_BIN = gitCandidates.find((b) => fs.existsSync(b));
if (!GIT_BIN) throw new Error('Fixed git binary not found');
const git = (...args) => execFileSync(GIT_BIN, args, { cwd: tmpRepo, encoding: 'utf8' }).trim();

try {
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

  // Deliberately dirty main working tree
  fs.writeFileSync(path.join(tmpRepo, 'src/invoice.js'), fs.readFileSync(path.join(tmpRepo, 'src/invoice.js'), 'utf8') + '\n// uncommitted dev edit\n');

  // Execute the LIVE 4-node Omega graph (omega-triage -> tirion-patch -> sonarqube-gate -> morning-handover)
  let avoidedLessons = [];
  try {
    const raw = JSON.parse(process.env.NIGHTWATCH_AVOIDED_LESSONS || '[]');
    if (Array.isArray(raw)) avoidedLessons = raw;
  } catch {
    avoidedLessons = [];
  }
  const graphRun = await runNightwatchOmegaGraph({
    shiftId: 'live-multifile',
    repoDir: tmpRepo,
    testCmd: `"${process.execPath}" --test test/pricing.test.js`,
    branchName: 'nightwatch/fix-omega-tirion-live',
    dryRun: false,
    reconciliationBrief: process.env.NIGHTWATCH_RECONCILIATION_BRIEF || '',
    avoidedLessons
  });

  console.log('[OMEGA->TIRION GRAPH TRACE]', JSON.stringify({
    ok: graphRun.ok,
    usedLiveLLM: graphRun.state.diagnosis?.usedLiveLLM,
    provider: graphRun.state.diagnosis?.provider,
    model: graphRun.state.diagnosis?.model,
    patch: graphRun.state.patch,
    trace: graphRun.trace,
    sha256: graphRun.sha256
  }, null, 2));

  if (!graphRun.ok || graphRun.state.patch?.filesChanged !== 2) {
    throw new Error('Live Omega->Tirion multi-file graph run failed');
  }
  console.log(`PASS: Omega executed Tirion (${graphRun.state.diagnosis.mode}) -> fixed 2 files in isolated worktree (${graphRun.state.patch.commitSha})`);
} finally {
  fs.rmSync(tmpRepo, { recursive: true, force: true });
}
