import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  recordOmegaMemoryLesson,
  recallOmegaMemoryLessons,
  runOmegaTriageStep,
} from '../src/omega-runtime.js';

test('Omega lifecycle: deduplication, triage context, anti-poisoning, and SHA-256 auto-invalidation', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-omega-life-'));
  const memPath = path.join(dir, 'lessons.json');
  const targetFile = path.join(dir, 'sample.js');

  try {
    fs.writeFileSync(targetFile, 'export const v = 1;\n', 'utf8');

    // Cold start -> MEMORY_MISS
    const cold = recallOmegaMemoryLessons(memPath, { targetFile, rule: 'javascript:S4036' });
    assert.equal(cold.length, 0);

    // Record same REVERTED lesson twice -> compacted to 1 entry with occurrences: 2
    recordOmegaMemoryLesson(memPath, {
      targetFile,
      rule: 'javascript:S4036',
      outcome: 'REVERTED',
      summary: 'Reverted patch attempt 1',
    });
    const second = recordOmegaMemoryLesson(memPath, {
      targetFile,
      rule: 'javascript:S4036',
      outcome: 'REVERTED',
      summary: 'Reverted patch attempt 2',
    });
    const raw = JSON.parse(fs.readFileSync(memPath, 'utf8'));
    assert.equal(raw.lessons.length, 1);
    assert.equal(second.occurrences, 2);
    assert.ok(second.fileHash && second.fileHash.length === 64);

    // Warm recall -> MEMORY_HIT + active triage context
    const warm = recallOmegaMemoryLessons(memPath, { targetFile, rule: 'javascript:S4036' });
    assert.equal(warm.length, 1);
    const triage = await runOmegaTriageStep({
      issue: { targetFile, rule: 'javascript:S4036', severity: 'MINOR', message: 'Test issue' },
      dryRun: true,
      recalledLessons: warm,
    });
    assert.equal(triage.recalledCount, 1);
    assert.equal(triage.memoryContextApplied, true);

    // Anti-poisoning -> unrelated target gets MEMORY_MISS
    const unrelated = recallOmegaMemoryLessons(memPath, {
      targetFile: path.join(dir, 'other.js'),
      rule: 'javascript:S1111',
    });
    assert.equal(unrelated.length, 0);

    // Refactor targetFile -> SHA-256 changes -> stale REVERTED block auto-invalidates
    fs.writeFileSync(targetFile, 'export const v = 2; // refactored\n', 'utf8');
    const postEdit = recallOmegaMemoryLessons(memPath, { targetFile, rule: 'javascript:S4036' });
    assert.equal(postEdit.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});