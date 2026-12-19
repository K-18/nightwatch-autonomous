import test from 'node:test';
import assert from 'node:assert/strict';
import { sortLatencies, medianLatency } from '../src/shift-metrics.js';

test('sortLatencies and medianLatency sort numerically', () => {
  assert.deepEqual(sortLatencies([120, 25, 8]), [8, 25, 120]);
  assert.equal(medianLatency([120, 25, 8]), 25);
});
