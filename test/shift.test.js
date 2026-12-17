import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runNightWatchShift } from '../src/shift.js';

describe('End-to-End NightWatch Shift Runner', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'nw-shift-test-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('runs a full dry-run shift, verifies WAL ledger, and produces reports', async () => {
    const res = await runNightWatchShift({
      hostRepoDir: tempDir,
      stateDir: join(tempDir, 'state'),
      skipAudio: true
    });

    assert.equal(res.ledgerValid, true);
    assert.equal(res.branches.length, 1);
    assert.equal(existsSync(res.handover.htmlPath), true);
    assert.equal(existsSync(res.handover.markdownPath), true);
  });
});
