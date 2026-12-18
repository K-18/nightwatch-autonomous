import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  generateStructuredPatch,
  applyStructuredEdits,
  writeFileAtomic,
} from '../src/llm-patch-engine.js';

test('LLM Patch Engine: parses structured JSON edits, applies atomically, and supports self-healing retry', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-llm-'));
  const target = path.join(dir, 'sample.js');
  try {
    writeFileAtomic(target, 'export const arr = [3, 1, 2];\nexport const sorted = arr.sort();\n');

    const prevKey = process.env.LLM_API_KEY;
    process.env.LLM_API_KEY = 'test-cloud-key';
    try {
      const result = await generateStructuredPatch({
        targetFile: 'sample.js',
        fileContent: fs.readFileSync(target, 'utf8'),
        issueSummary: 'Fix javascript:S2871 by providing a comparator to Array.sort()',
        previousError: 'AssertionError: expected numeric sort',
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({
            choices: [{
              message: {
                content: JSON.stringify({
                  explanation: 'Add numeric comparator to sort()',
                  edits: [{ search: 'arr.sort()', replace: 'arr.sort((a, b) => a - b)' }],
                }),
              },
            }],
          }),
        }),
      });

      assert.equal(result.providerUsed, 'llm_cloud');
      const applied = applyStructuredEdits(target, result.patch.edits);
      assert.equal(applied.appliedCount, 1);

      const updated = fs.readFileSync(target, 'utf8');
      assert.ok(updated.includes('arr.sort((a, b) => a - b)'));
    } finally {
      if (prevKey === undefined) delete process.env.LLM_API_KEY;
      else process.env.LLM_API_KEY = prevKey;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});