import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanDocsDrift } from '../src/docs-drift-checker.js';
import { huntFlakyTest } from '../src/flaky-test-hunter.js';

test('scanDocsDrift passes on current repository and catches broken links & missing scripts', () => {
  const live = scanDocsDrift(process.cwd());
  assert.equal(live.ok, true);
  assert.ok(live.filesScanned >= 1);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-drift-test-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }), 'utf8');
    fs.writeFileSync(path.join(tmpDir, 'README.md'), 'See [Ghost](./docs/DOES_NOT_EXIST.md) and run `npm run fake:cmd`.', 'utf8');
    const report = scanDocsDrift(tmpDir);
    assert.equal(report.ok, false);
    assert.equal(report.driftCount, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('huntFlakyTest rejects unsafe paths and confirms deterministic test stability', async () => {
  const bad = await huntFlakyTest(process.cwd(), '../package.json', 2);
  assert.equal(bad.ok, false);

  const good = await huntFlakyTest(process.cwd(), 'test/enterprise-governance.test.mjs', 2);
  assert.equal(good.ok, true);
  assert.equal(good.flaky, false);
  assert.equal(good.status, 'STABLE_PASS');
});