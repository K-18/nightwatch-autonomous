import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPreflightChecks, writeLiveHeartbeat } from '../src/preflight.js';
import {
  applyDeterministicNormalizeFix,
  seedLiveDemoFixture,
  verifySurgicalDiff
} from '../src/live-demo-patch.js';

describe('Pre-Flight Checks, Live Heartbeat & Deterministic Live Patcher', () => {
  it('validates pre-flight checks and writes STATUS.md live heartbeat', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nw-pre-'));
    try {
      const okRes = runPreflightChecks({ targetDir: tempDir, remainingQuotaRatio: 0.8 });
      assert.equal(okRes.ok, true);

      const failRes = runPreflightChecks({ targetDir: tempDir, remainingQuotaRatio: 0.1 });
      assert.equal(failRes.ok, false);

      const statusPath = writeLiveHeartbeat(tempDir, {
        shiftId: 'shift-demo',
        phase: 'RUNNING',
        currentTask: 'src/strings.js',
        completed: 1,
        skipped: 0,
        remainingQuotaRatio: 0.8
      });
      assert.equal(existsSync(statusPath), true);
      const text = readFileSync(statusPath, 'utf8');
      assert.ok(text.includes('shift-demo'));
      assert.ok(text.includes('src/strings.js'));
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('applies a real surgical fix on a seeded fixture without needing external LLM quota', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nw-live-'));
    try {
      const filePath = seedLiveDemoFixture(tempDir);
      const patch = applyDeterministicNormalizeFix(filePath);
      assert.equal(patch.applied, true);
      assert.ok(patch.changedLines > 0 && patch.changedLines <= 10);

      const updated = readFileSync(filePath, 'utf8');
      assert.ok(updated.includes('localeCompare'));

      const bigDiff = verifySurgicalDiff('a\n', '1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12\n', { maxChangedLines: 5 });
      assert.equal(bigDiff.surgical, false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
