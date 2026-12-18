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
import { computeTestSeal, checkDiffBudget } from '../src/security.js';
import { findLatestIncompleteShift } from '../src/pull-the-plug.js';

test('3-way closed loop: Sonar issue -> Omega memory -> Tirion guardrails -> crash/resume self-heal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-tri-sponsor-'));
  const memPath = path.join(dir, 'memory', 'lessons.json');
  const runsDir = path.join(dir, 'runs');
  const shiftDir = path.join(runsDir, 'tri-shift-01');
  const targetFile = path.join(dir, 'src', 'worker.js');
  const testFile = path.join(dir, 'test', 'worker.test.js');

  try {
    fs.mkdirSync(path.dirname(targetFile), { recursive: true });
    fs.mkdirSync(path.dirname(testFile), { recursive: true });
    fs.mkdirSync(shiftDir, { recursive: true });
    fs.writeFileSync(targetFile, 'export const run = () => 1;\n', 'utf8');
    fs.writeFileSync(testFile, 'assert.equal(1, 1);\n', 'utf8');

    const sonarIssue = {
      rule: 'javascript:S2871',
      targetFile,
      severity: 'CRITICAL',
      message: 'Provide a compare function to sort()',
    };

    // 1. Cold Omega recall -> MEMORY_MISS -> triage proceeds
    const cold = recallOmegaMemoryLessons(memPath, { targetFile, rule: sonarIssue.rule });
    assert.equal(cold.length, 0);
    const triage1 = await runOmegaTriageStep({ issue: sonarIssue, dryRun: true, recalledLessons: cold });
    assert.equal(triage1.memoryContextApplied, false);

    // 2. Tirion guardrails: verify test-seal & block scope creep
    const sealBefore = computeTestSeal([testFile]);
    const badDiff = 'diff --git a/package.json b/package.json\n--- a/package.json\n+++ a/package.json\n@@ -1 +1 @@\n-a\n+b\n';
    assert.equal(checkDiffBudget(badDiff, ['src/'], 50).ok, false);
    assert.deepEqual(computeTestSeal([testFile]), sealBefore);

    // 3. Simulated Tirion revert -> Omega persists REVERTED lesson with fileHash
    recordOmegaMemoryLesson(memPath, {
      targetFile,
      rule: sonarIssue.rule,
      outcome: 'REVERTED',
      summary: 'Tirion worktree rejected patch; rolled back cleanly',
    });

    // 4. Simulated mid-shift crash checkpoint -> findLatestIncompleteShift recovers it
    fs.writeFileSync(
      path.join(shiftDir, 'checkpoint.json'),
      JSON.stringify({
        shiftId: 'tri-shift-01',
        status: 'RUNNING',
        completedSteps: ['cycle-1-omega-triage', 'cycle-1-tirion-patch'],
        nextCycle: 2,
      }),
      'utf8'
    );
    const recovered = findLatestIncompleteShift(runsDir);
    assert.ok(recovered?.checkpoint);
    assert.equal(recovered.shiftId, 'tri-shift-01');
    assert.equal(recovered.checkpoint.nextCycle, 2);

    // 5. Post-recovery cycle 2: Omega recalls REVERTED lesson -> active triage context
    const warm = recallOmegaMemoryLessons(memPath, { targetFile, rule: sonarIssue.rule });
    assert.equal(warm.length, 1);
    const triage2 = await runOmegaTriageStep({ issue: sonarIssue, dryRun: true, recalledLessons: warm });
    assert.equal(triage2.memoryContextApplied, true);

    // 6. Target file refactored -> stale REVERTED block auto-invalidates
    fs.writeFileSync(targetFile, 'export const run = () => 2; // refactored\n', 'utf8');
    const postEdit = recallOmegaMemoryLessons(memPath, { targetFile, rule: sonarIssue.rule });
    assert.equal(postEdit.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});