import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runUnifiedNightWatchCli } from '../src/run-nightwatch.js';

describe('Unified NightWatch CLI Runner', () => {
  it('runs a full dry-run shift via the unified entrypoint and emits HTML/MD reports + manifest', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nw-cli-'));
    try {
      mkdirSync(join(tempDir, 'src'), { recursive: true });
      writeFileSync(join(tempDir, 'src', 'core.js'), 'export const core = () => 1;\n', 'utf8');

      const out = await runUnifiedNightWatchCli(['--dry-run', '--target', tempDir, '--max-tasks', '2']);
      assert.equal(out.dryRun, true);
      assert.equal(out.completedCount, 1);
      assert.equal(existsSync(out.htmlPath), true);
      assert.equal(existsSync(out.mdPath), true);
      assert.equal(existsSync(out.checkpointPath), true);
      assert.ok(out.manifestDigest);

      const html = readFileSync(out.htmlPath, 'utf8');
      assert.ok(html.includes('Pre-Bug Hot-Spot Radar'));
      assert.ok(html.includes('Executed Tasks &amp; Provenance'));
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
