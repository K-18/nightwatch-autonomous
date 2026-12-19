import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluatePullRequestGate, handlePrGateOutcome } from '../src/pr-gate.js';
import { recallOmegaMemoryLessons } from '../src/omega-runtime.js';

test('Tier 4: SonarCloud PR gate returns SAFE_READY on OK and auto-rollbacks + teaches Omega on ERROR', async () => {
  const okGate = await evaluatePullRequestGate({
    projectKey: 'K-18_nightwatch-autonomous',
    pullRequest: '42',
    token: 'test-token',
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ projectStatus: { status: 'OK', conditions: [] } }),
    }),
  });
  assert.equal(okGate.ok, true);
  assert.equal(okGate.verdict, 'SAFE_READY');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-pr-gate-'));
  const memPath = path.join(dir, 'lessons.json');
  const targetFile = path.join(dir, 'patch-target.js');
  try {
    fs.writeFileSync(targetFile, 'export const x = 1;\n', 'utf8');
    const badGate = await evaluatePullRequestGate({
      projectKey: 'K-18_nightwatch-autonomous',
      pullRequest: '43',
      token: 'test-token',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ projectStatus: { status: 'ERROR', conditions: [] } }),
      }),
    });
    assert.equal(badGate.ok, false);
    assert.equal(badGate.verdict, 'HUMAN_REVIEW');

    let rolledBack = false;
    const outcome = await handlePrGateOutcome({
      gateResult: badGate,
      memoryPath: memPath,
      targetFile,
      rule: 'javascript:S2871',
      onRollback: async () => { rolledBack = true; },
    });
    assert.equal(rolledBack, true);
    assert.equal(outcome.action, 'ROLLBACK_AND_LEARN');

    const recalled = recallOmegaMemoryLessons(memPath, { targetFile, rule: 'javascript:S2871' });
    assert.equal(recalled.length, 1);
    assert.equal(recalled[0].outcome, 'REVERTED');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tier 5 & 6: Interactive Human-in-the-Loop review API, Observatory UI, and ship:check are wired', () => {
  const dashSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'dashboard.js'), 'utf8');
  const obsHtml = fs.readFileSync(path.join(process.cwd(), 'src', 'observatory.html'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));

  assert.ok(dashSrc.includes('/api/control/review'));
  assert.ok(dashSrc.includes('recordOmegaMemoryLesson'));
  assert.ok(obsHtml.includes('submitHumanReview'));
  assert.ok(obsHtml.includes('Reject &amp; Teach Omega'));
  assert.ok(Boolean(pkg.scripts['ship:check']));
});