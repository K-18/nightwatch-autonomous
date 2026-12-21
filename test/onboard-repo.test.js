import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { onboardRepository } from '../scripts/onboard-repo.mjs';

test('onboardRepository runs cleanly in --dry-run on NightWatch without mutating disk', () => {
  const report = onboardRepository({ target: process.cwd(), dryRun: true });
  assert.equal(report.ok, true);
  assert.equal(report.dryRun, true);
  assert.ok(report.sourceFilesCount > 10);
  assert.deepEqual(report.writtenFiles, []);
});

test('onboardRepository generates .nightwatch.json and AGENTS.md for an external repo', () => {
  const tmpDir = path.resolve('runs', '_test-onboard-' + Date.now());
  fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'sample-external-lib' }), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'src', 'index.js'), 'export function parseInput(v) { return String(v || "").trim(); }\n', 'utf8');
  try {
    const report = onboardRepository({ target: tmpDir, dryRun: false });
    assert.equal(report.ok, true);
    assert.equal(report.repoName, 'sample-external-lib');
    assert.equal(report.untestedExportsCount, 1);
    assert.ok(report.writtenFiles.includes('.nightwatch.json'));
    assert.ok(report.writtenFiles.includes('AGENTS.md'));
    assert.ok(fs.existsSync(path.join(tmpDir, '.nightwatch.json')));
    assert.ok(fs.existsSync(path.join(tmpDir, 'AGENTS.md')));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
