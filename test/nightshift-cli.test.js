import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runNightShiftCli } from '../src/nightshift-cli.js';
import { hasFailedLesson } from '../src/shift-safety.js';

describe('Unified NightShift CLI (6h loop, failure prevention, memory, 60-Second Coffee)', () => {
  it('runs multi-cycle --dry-run shift and writes 60-Second Coffee MD + HTML + timeline', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nw-coffee-'));
    try {
      const res = await runNightShiftCli([
        '--target', dir,
        '--shift-id', 'coffee-demo-1',
        '--max-cycles', '2',
        '--dry-run',
        '--json'
      ]);

      assert.equal(res.status, 'COMPLETED');
      const mdPath = join(dir, 'runs', 'coffee-demo-1', 'MORNING_HANDOVER.md');
      const htmlPath = join(dir, 'runs', 'coffee-demo-1', 'morning-report.html');
      assert.equal(existsSync(mdPath), true);
      assert.equal(existsSync(htmlPath), true);

      const md = readFileSync(mdPath, 'utf8');
      assert.ok(md.includes('60-Second Coffee Morning Handover'));
      assert.ok(md.includes('Green — Ready to Merge (1)'));
    assert.ok(md.includes('(x2)'));
      assert.ok(md.includes('Pull-the-Plug Resilience Timeline'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('auto-reverts on failing post-patch test, records memory/lessons.json, and reports LOCAL_GATE_FAIL gate honestly', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nw-revert-'));
    try {
      mkdirSync(join(dir, 'src'), { recursive: true });
      const file = join(dir, 'src', 'strings.js');
      const original = 'export const s = (arr) => [...arr].sort();\n';
      writeFileSync(file, original, 'utf8');

      const res = await runNightShiftCli(
        [
          '--target', dir,
          '--shift-id', 'revert-demo-1',
          '--file', 'src/strings.js',
          '--rule', 'javascript:S2871',
          '--test-cmd', 'node -e "process.exit(1)"',
          '--json'
        ],
        { PATH: process.env.PATH || '' }
      );

      assert.equal(res.status, 'COMPLETED');
      assert.equal(res.qualityGate, 'LOCAL_GATE_FAIL');
      assert.equal(readFileSync(file, 'utf8'), original);
      assert.equal(hasFailedLesson(join(dir, 'memory', 'lessons.json'), 'src/strings.js', 'javascript:S2871'), true);

      const md = readFileSync(join(dir, 'runs', 'revert-demo-1', 'MORNING_HANDOVER.md'), 'utf8');
      assert.ok(md.includes('Red — Auto-Reverted Safely (1)'));
      assert.ok(md.includes('`LOCAL_GATE_FAIL`'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
