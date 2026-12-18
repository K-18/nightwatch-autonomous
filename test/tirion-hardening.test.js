import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeTestSeal, checkDiffBudget } from '../src/security.js';

test('Tirion guardrails: test-seal detects content tampering and diff-budget blocks scope creep', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-tirion-guard-'));
  const tFile = path.join(dir, 'sample.test.js');
  try {
    fs.writeFileSync(tFile, 'assert.equal(1, 1);\n', 'utf8');
    const before = computeTestSeal([tFile]);
    fs.writeFileSync(tFile, '// weakened test\n', 'utf8');
    const after = computeTestSeal([tFile]);
    assert.notDeepEqual(before, after);

    const unauthorizedDiff = [
      'diff --git a/.github/workflows/ci.yml b/.github/workflows/ci.yml',
      '--- a/.github/workflows/ci.yml',
      '+++ b/.github/workflows/ci.yml',
      '@@ -1 +1 @@',
      '-run: npm test',
      '+run: echo skipped',
    ].join('\n');
    const budget = checkDiffBudget(unauthorizedDiff, ['src/', 'sample-workspace/'], 50);
    assert.equal(budget.ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});