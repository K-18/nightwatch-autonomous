import test from 'node:test';
import assert from 'node:assert/strict';
import { runFlakyTestHunter, runDependencyWatch, runDocsDriftCheck } from '../src/night-crew-tiers.js';

test('3-Tier Night Crew executes real Flaky Test, Dependency, and Docs Drift checks', () => {
  const t1 = runFlakyTestHunter({ testFiles: ['test/tirion-hardening.test.js'], runs: 2 });
  assert.equal(t1.tier, 1);
  assert.equal(t1.results[0].status, 'STABLE');
  assert.equal(t1.flakyCount, 0);

  const t2 = runDependencyWatch();
  assert.equal(t2.tier, 2);
  assert.equal(typeof t2.vulnerabilities, 'number');

  const t3 = runDocsDriftCheck();
  assert.equal(t3.tier, 3);
  assert.ok(t3.totalFlags > 0);
  assert.ok(t3.totalRoutes > 0);
});