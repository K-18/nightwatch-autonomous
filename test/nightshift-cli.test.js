import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runNightShiftCli } from '../src/nightshift-cli.js';

describe('NightShift CLI (--resume & 2-agent handoff)', () => {
  it('runs a full handoff via CLI flags and writes shift.log + MORNING_HANDOVER.md', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nw-cli-'));
    try {
      const res = await runNightShiftCli([
        '--target', dir,
        '--shift-id', 'cli-demo-1',
        '--file', 'src/strings.js',
        '--rule', 'javascript:S2871',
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
});
