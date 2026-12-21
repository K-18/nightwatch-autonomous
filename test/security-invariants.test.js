import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireShiftLock, applyPatchWithRollback, sha256Text } from '../src/security-invariants.js';
import { extractModuleImports } from '../src/import-scanner.js';
import { runUnifiedNightWatchCli } from '../src/run-nightwatch.js';

describe('10 Loophole Hardening Checks', () => {
  it('computes real SHA-256 digests, enforces shift lock, and rolls back oversized diffs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nw-10-'));
    try {
      assert.equal(sha256Text('abc').length, 64);

      const lockA = acquireShiftLock(dir, 'shift-a');
      const lockB = acquireShiftLock(dir, 'shift-b');
      assert.equal(lockA.acquired, true);
      assert.equal(lockB.acquired, false);
      lockA.release();

      const file = join(dir, 'bad.js');
      writeFileSync(file, 'const x = [3, 1, 2].sort();\n', 'utf8');
      const rolled = applyPatchWithRollback(file, { maxChangedLines: 0 });
      assert.equal(rolled.ok, false);
      assert.equal(rolled.rolledBack, true);
      assert.equal(readFileSync(file, 'utf8'), 'const x = [3, 1, 2].sort();\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('extracts static, dynamic, and require imports cleanly', () => {
    const code = `
      import a from './a.js';
      export { b } from './b.js';
      const c = await import('./c.js');
      const d = require('./d.js');
    `;
    const imports = extractModuleImports(code);
    assert.deepEqual(imports, ['./a.js', './c.js', './d.js']);
  });

  it('runs end-to-end unified CLI with heartbeat, real file diff, and HTML/MD reports', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nw-e2e-'));
    try {
      mkdirSync(join(dir, 'src'), { recursive: true });
      writeFileSync(join(dir, 'src', 'list.js'), 'export const s = (arr) => [...arr].sort();\n', 'utf8');

      const out = await runUnifiedNightWatchCli(['--target', dir, '--max-tasks', '1']);
      assert.equal(out.preflightOk, true);
      assert.equal(existsSync(out.statusPath), true);
      assert.equal(existsSync(out.htmlPath), true);
      assert.equal(existsSync(out.mdPath), true);
      assert.equal(out.manifestDigest.length, 64);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
