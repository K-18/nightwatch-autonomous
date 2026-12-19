import test from 'node:test';
import assert from 'node:assert/strict';
import { remediateNightCrewFindings } from '../src/night-crew-tiers.js';

test('3-Tier Night Crew integrates with auto-PR remediation pipeline in dry-run mode', () => {
  const res = remediateNightCrewFindings({ targetDir: process.cwd(), dryRun: true, flakyRuns: 1 });
  assert.equal(res.dryRun, true);
  assert.equal(res.scan.tiers.length, 3);
  assert.equal(typeof res.actionsCount, 'number');
  assert.ok(Array.isArray(res.actions));
});