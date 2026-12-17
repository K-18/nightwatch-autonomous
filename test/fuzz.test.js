import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateAdversarialInputs, runAdversarialBreaker } from '../src/fuzz.js';

describe('Adversarial Red-Team Breaker', () => {
  it('passes on a defensive function that handles hostile inputs safely', () => {
    const safeFn = (x) => (typeof x === 'string' ? x.slice(0, 100) : String(x ?? ''));
    const res = runAdversarialBreaker(safeFn);
    assert.equal(res.passed, true);
    assert.equal(res.total, generateAdversarialInputs().length);
    assert.equal(res.prototypePolluted, false);
  });

  it('catches unexpected non-TypeError crashes', () => {
    const buggyFn = (x) => {
      if (x === null) throw new Error('Unhandled null crash');
      return x;
    };
    const res = runAdversarialBreaker(buggyFn);
    assert.equal(res.passed, false);
    assert.equal(res.failures.length, 1);
  });
});
