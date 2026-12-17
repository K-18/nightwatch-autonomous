import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runShadowCanary } from '../src/canary.js';

describe('Shadow Canary A/B Replay', () => {
  it('passes when baseline and candidate return identical outputs without mutation', () => {
    const baseline = (arr) => [...arr].sort((a, b) => a - b);
    const candidate = (arr) => arr.slice().sort((a, b) => a - b);
    const res = runShadowCanary(baseline, candidate, [[[3, 1, 2]], [[]], [[-5, 0, 5]]]);
    assert.equal(res.passed, true);
    assert.equal(res.matched, 3);
    assert.equal(res.mutationDetected, false);
  });

  it('flags unintended input mutation drift', () => {
    const baseline = (arr) => [...arr].sort((a, b) => a - b);
    const mutatingCandidate = (arr) => arr.sort((a, b) => a - b);
    const res = runShadowCanary(baseline, mutatingCandidate, [[[3, 1, 2]]]);
    assert.equal(res.passed, false);
    assert.equal(res.mutationDetected, true);
  });
});
