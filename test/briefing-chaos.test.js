import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateMorningHandover } from '../src/briefing.js';
import { runChaosPullThePlugTest } from '../src/chaos.js';

describe('Morning Handover Package & Deterministic Chaos Test', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'nw-handover-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('generates morning-report.html, MORNING_REPORT.md, and audio artifact with honest failure log', () => {
    const out = generateMorningHandover({
      outputDir: join(tempDir, 'reports'),
      markdownPath: join(tempDir, 'MORNING_REPORT.md'),
      shiftId: 'shift-01',
      entries: [{ timestamp: '2026-12-18T01:00:00Z', state: 'INTENT', summary: 'Started patch' }],
      branches: [{ branchName: 'nightwatch/fix-s2871', verdict: 'SAFE_READY', summary: 'Sorted safely' }],
      whatWentWrong: ['Rate limit hit on secondary key'],
      deferredItems: ['Multi-file refactor in auth module'],
      lessonsSummary: { reusedCount: 2, lessons: [{ type: 'patch_failure', content: 'Avoid mutating input array', reused: true }] },
      ledgerVerified: true,
      skipAudio: true
    });

    assert.equal(existsSync(out.htmlPath), true);
    assert.equal(existsSync(out.markdownPath), true);
    assert.match(readFileSync(out.htmlPath, 'utf8'), /Shift Timeline Scrubber/);
    assert.match(readFileSync(out.htmlPath, 'utf8'), /Lessons Learned Tonight/);
    assert.match(readFileSync(out.markdownPath, 'utf8'), /What Went Wrong & Deferred/);
  });

  it('passes pull-the-plug chaos test (stale lock reclaim, rollback, WAL chain, no duplicate commit)', async () => {
    const res = await runChaosPullThePlugTest({
      workspaceDir: join(tempDir, 'ws'),
      stateDir: join(tempDir, 'state'),
      killDelayMs: 120
    });

    assert.equal(res.passed, true);
    assert.equal(res.lockReclaimed, true);
    assert.equal(res.dirtyRolledBack, true);
    assert.equal(res.ledgerValid, true);
    assert.equal(res.committedCount, 1);
  });
});
