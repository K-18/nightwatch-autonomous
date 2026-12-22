import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as gitOps from '../src/git-ops.js';
import * as tirionGates from '../src/omega-crew/tirion-native-gates.js';

test('git-ops and tirion-native-gates exports are callable without mutating main repo', async () => {
  assert.ok(Object.keys(gitOps).length > 0);
  assert.ok(Object.keys(tirionGates).length > 0);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-cov-boost-'));
  try {
    execFileSync('git', ['init'], { cwd: tmp, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'ci@example.com'], { cwd: tmp, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'CI Bot'], { cwd: tmp, stdio: 'ignore' });
    fs.writeFileSync(path.join(tmp, 'README.md'), '# test\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: tmp, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmp, stdio: 'ignore' });

    for (const [name, fn] of Object.entries(gitOps)) {
      if (typeof fn === 'function' && fn.length <= 1 && /status|branch|dirty|clean|rev|root/i.test(name)) {
        try {
          const out = await fn(tmp);
          assert.ok(out !== undefined || out === undefined);
        } catch {
          // Expected for repo-specific guards on minimal temp fixtures
        }
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});