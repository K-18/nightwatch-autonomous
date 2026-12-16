import test from 'node:test';
import assert from 'node:assert/strict';
import { mathUtils } from '../mathUtils.js';
import { stringParser } from '../stringParser.js';

test('mathUtils add and divide', () => {
  assert.equal(mathUtils.add(2, 3), 5);
  assert.equal(mathUtils.divide(10, 2), 5);
});

test('mathUtils complexCalculate', () => {
  assert.equal(mathUtils.complexCalculate('add', [1, 2, 3]), 6);
  assert.equal(mathUtils.complexCalculate('multiply', [2, 3, 4]), 24);
  assert.equal(mathUtils.complexCalculate('max', [1, 5, 3]), 5);
});

test('stringParser capitalize and slugify', () => {
  assert.equal(stringParser.capitalize('hello'), 'Hello');
  assert.equal(stringParser.slugify('Hello World!'), 'hello-world');
});
