import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNightWatchMemory, computeErrorHash } from '../src/memory.js';

describe('NightWatchMemory (@future-agi/omega-memory 3-channel store)', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'nw-mem-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('persists patch_failure records across restarts and generates avoidance prompts', async () => {
    const mem1 = createNightWatchMemory({ stateDir: tempDir });
    const { errorHash } = await mem1.recordPatchFailure({
      file: 'src/parser.js',
      ruleId: 'javascript:S2871',
      failedApproach: 'mutating array in place with sort()',
      reason: 'Shadow Canary detected input mutation drift'
    });

    assert.equal(errorHash, computeErrorHash('src/parser.js', 'javascript:S2871', 'Shadow Canary detected input mutation drift'));

    // Simulate process restart reading back from disk
    const mem2 = createNightWatchMemory({ stateDir: tempDir });
    const count = await mem2.getFailureCount({ file: 'src/parser.js', ruleId: 'javascript:S2871' });
    assert.equal(count, 1);

    const prompt = await mem2.getAvoidancePrompt({ file: 'src/parser.js', ruleId: 'javascript:S2871' });
    assert.match(prompt, /Do NOT try "mutating array in place with sort\(\)" again/);
    assert.match(prompt, /Shadow Canary detected input mutation drift/);
  });

  it('deduplicates codebase_pattern conventions and formats them for Patcher prompts', async () => {
    const mem = createNightWatchMemory({ stateDir: tempDir });
    const first = await mem.recordCodebasePattern({
      pattern: 'This repo uses Node built-in node:test and assert/strict, not Jest.',
      category: 'testing'
    });
    const second = await mem.recordCodebasePattern({
      pattern: 'This repo uses Node built-in node:test and assert/strict, not Jest.',
      category: 'testing'
    });

    assert.equal(first.deduplicated, false);
    assert.equal(second.deduplicated, true);

    const prompt = await mem.getCodebasePatternsPrompt();
    assert.match(prompt, /node:test and assert\/strict/);
  });

  it('adjusts Blast-Radius Risk Gate thresholds from human_feedback and builds shift summary', async () => {
    const mem = createNightWatchMemory({ stateDir: tempDir });
    await mem.recordHumanFeedback({
      branch: 'nightwatch/fix-101',
      decision: 'rejected',
      filesChanged: 3,
      diffLines: 95,
      note: 'Too broad for unattended fix'
    });

    const tightened = await mem.getRiskThresholds();
    assert.equal(tightened.maxFilesForSafeReady, 1);
    assert.equal(tightened.maxDiffLinesForSafeReady, 60);

    await mem.recordPatchFailure({
      file: 'src/utils.js',
      ruleId: 'S1234',
      failedApproach: 'regex rewrite',
      reason: 'timed out on oversized input'
    });
    await mem.getAvoidancePrompt({ file: 'src/utils.js', ruleId: 'S1234' });

    const summary = await mem.getShiftLessonsSummary();
    assert.equal(summary.totalEntries, 2);
    assert.equal(summary.channels.patchFailures, 1);
    assert.equal(summary.channels.humanFeedback, 1);
    assert.ok(summary.reusedCount >= 2);
  });
});
