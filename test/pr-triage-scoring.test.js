import test from 'node:test';
import assert from 'node:assert/strict';
import { sortRiskScores, formatTriageSeverity } from '../src/omega-crew/pr-triage-scoring.js';

test('sortRiskScores sorts risk numbers ascending numerically', () => {
  assert.deepEqual(sortRiskScores([95, 12, 4, 40]), [4, 12, 40, 95]);
});

test('formatTriageSeverity distinguishes critical HIGH vs non-critical MEDIUM tiers', () => {
  assert.equal(formatTriageSeverity(90, true), 'HIGH:BLOCK');
  assert.equal(formatTriageSeverity(90, false), 'MEDIUM:BLOCK');
  assert.equal(formatTriageSeverity(40, false), 'MEDIUM:WATCH');
});
