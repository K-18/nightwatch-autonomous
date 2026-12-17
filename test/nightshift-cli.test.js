import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runNightShiftCli } from '../src/nightshift-cli.js';

describe('NightShift CLI (--resume, --dry-run, and honest live mode)', () => {
  it('runs a full handoff in --dry-run mode and writes shift.log + MORNING_HANDOVER.md', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nw-cli-dry-'));
    try {
      const res = await runNightShiftCli([
        '--target', dir,
        '--shift-id', 'cli-demo-1',
        '--file', 'src/strings.js',
        '--rule', 'javascript:S2871',
        '--dry-run',
        '--json'
      ]);

      assert.equal(res.status, 'COMPLETED');
      assert.equal(res.shiftId, 'cli-demo-1');
      assert.equal(existsSync(res.logPath), true);
      assert.equal(existsSync(join(dir, 'runs', 'cli-demo-1', 'MORNING_HANDOVER.md')), true);

      const log = readFileSync(res.logPath, 'utf8');
      assert.ok(log.includes('FINISHED shift=cli-demo-1 status=COMPLETED'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('honestly flags UNCONFIGURED SonarQube gate in live mode when SONAR_TOKEN is absent', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nw-cli-live-'));
    try {
      const res = await runNightShiftCli(
        ['--target', dir, '--shift-id', 'cli-live-1', '--json'],
        { PATH: process.env.PATH || '' }
      );

      assert.equal(res.status, 'COMPLETED');
      const handover = readFileSync(join(dir, 'runs', 'cli-live-1', 'MORNING_HANDOVER.md'), 'utf8');
      assert.ok(handover.includes('`UNCONFIGURED`'));
      assert.ok(handover.includes('YES — inspect checkpoint'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
