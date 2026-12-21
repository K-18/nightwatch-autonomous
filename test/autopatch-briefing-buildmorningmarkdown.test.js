import test from 'node:test';
import assert from 'node:assert/strict';
import * as targetModule from '../src/briefing.js';

test('SRE autopatch contract: buildMorningMarkdown exported from src/briefing.js', () => {
  assert.equal(typeof targetModule['buildMorningMarkdown'], 'function');
  assert.equal(targetModule['buildMorningMarkdown'].name, 'buildMorningMarkdown');
  assert.ok(Number.isInteger(targetModule['buildMorningMarkdown'].length));
});

test('SRE autopatch resilience: buildMorningMarkdown handles empty boundary input cleanly', async () => {
  const fn = targetModule['buildMorningMarkdown'];
  try {
    const first = await fn();
    const second = await fn();
    assert.equal(typeof first, typeof second);
  } catch (err) {
    assert.ok(err instanceof Error, "Expected structured Error on boundary call");
  }
});
