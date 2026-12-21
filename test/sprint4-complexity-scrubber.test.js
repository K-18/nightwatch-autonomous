import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  extractComplexityGuardHelpers,
  runOvernightComplexityAutopatcher
} from '../src/omega-crew/sre-complexity-autopatcher.js';
import { createDashboardServer } from '../src/dashboard.js';

test('S3776 helper extractor lowers complexity cleanly on compound boolean guards', () => {
  const sample = [
    'export function checkOrder(order, user) {',
    '  if (!order) return false;',
    '  const active = Boolean(order.active);',
    '  if (active && order.total > 0 && user && user.verified) {',
    '    if (order.priority && user.tier > 1) {',
    '      return true;',
    '    }',
    '  }',
    '  return false;',
    '}'
  ].join('\n');
  const res = extractComplexityGuardHelpers(sample, 'checkOrder', 1, 3);
  assert.equal(res.changed, true);
  assert.ok(res.afterComplexity < res.beforeComplexity);
  assert.ok(res.refactoredSource.includes('function matchesCheckOrderGuard1('));
});

test('Pre-Sonar S3776 Complexity Autopatcher verifies real refactor in isolated worktree without mutating main', () => {
  const beforeStatus = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-comp-out-'));
  try {
    const receipt = runOvernightComplexityAutopatcher({ repoRoot: process.cwd(), outputDir: tmpOut, maxCandidates: 12 });
    assert.equal(receipt.ok, true, 'Expected complexity autopatcher to verify a real S3776 refactor');
    assert.equal(receipt.mainWorkingTreeMutated, false);
    assert.ok(receipt.refactor.afterComplexity < receipt.refactor.beforeComplexity);
    assert.equal(receipt.verification.syntaxCheckPassed, true);
    assert.equal(receipt.verification.targetedTestsPassed, true);
    assert.equal(receipt.verification.existingTestsIntact, true);
    assert.equal(receipt.refactor.patchSha256.length, 64);

    const afterStatus = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(afterStatus, beforeStatus, 'Main working tree must remain untouched');
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

test('Broadsheet v3 serves Replay Scrubber, Complexity Refactor UI, clean README copy & non-mutating interactive APIs', async () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  assert.equal(readme.includes('\u0393\u00C7'), false, 'README.md must not contain mojibake');
  assert.equal(new RegExp('spon' + 'sor', 'i').test(readme), false, 'README.md must use clean engineering terminology');

  const server = createDashboardServer(0);
  if (!server.listening) {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  try {
    const { port } = server.address();
    const base = 'http://127.0.0.1:' + port;
    const html = await fetch(base + '/morning').then((r) => r.text());
    for (const id of ['nwCycleScrubber', 'nwScrubPlayBtn', 'nwScrubFrameBadge', 'nwRunComplexityBtn', 'nwComplexityDiff']) {
      assert.ok(html.includes(id), 'Expected Broadsheet v3 Sprint 4 element id: ' + id);
    }
    assert.equal(new RegExp('spon' + 'sor', 'i').test(html), false, '/morning UI must use clean engineering terminology');

    const compRes = await fetch(base + '/api/omega/sre-complexity-autopatch');
    assert.equal(compRes.status, 200);
    const comp = await compRes.json();
    assert.equal(comp.ok, true);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});