import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import { join } from 'node:path';
import { acquireFileLock, releaseFileLock, isPidAlive } from '../src/file-lock.js';
import { runNightShiftCli } from '../src/nightshift-cli.js';

test('atomic file lock enforces mutual exclusion and reclaims stale dead-PID locks', () => {
  const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'nw-lock-test-'));
  try {
    const first = acquireFileLock(tmpDir, 'src/math.js', 'agent-a');
    assert.equal(first.ok, true);

    const second = acquireFileLock(tmpDir, 'src/math.js', 'agent-b');
    assert.equal(second.ok, false);
    assert.match(second.reason, /file_locked_by_agent-a/);

    releaseFileLock(tmpDir, 'src/math.js');
    const third = acquireFileLock(tmpDir, 'src/math.js', 'agent-b');
    assert.equal(third.ok, true);

    // Overwrite lock with a dead PID and verify automatic reclaim
    fs.writeFileSync(
      third.lockPath,
      JSON.stringify({ pid: 999999, owner: 'crashed-agent', targetFile: 'src/math.js', createdAt: Date.now(), ttlMs: 300000 }),
      'utf8'
    );
    assert.equal(isPidAlive(999999), false);

    const reclaimed = acquireFileLock(tmpDir, 'src/math.js', 'agent-c');
    assert.equal(reclaimed.ok, true);
    reclaimed.release();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('runNightShiftCli auto-cleans stale pid-999999 .nightwatch.lock and passes local mock Quality Gate on a 2nd file', async () => {
  const tmpRoot = fs.mkdtempSync(join(os.tmpdir(), 'nw-gate-test-'));
  const targetDir = join(tmpRoot, 'repo');
  const runsDir = join(tmpRoot, 'runs');
  fs.mkdirSync(join(targetDir, 'src'), { recursive: true });
  fs.mkdirSync(runsDir, { recursive: true });

  // Second-file fixture outside strings.js
  fs.writeFileSync(
    join(targetDir, 'src', 'calculator.js'),
    'export function sumPositive(nums) {\n  var total = 0;\n  for (const n of nums) if (n > 0) total += n;\n  return total;\n}\n',
    'utf8'
  );

  // Plant stale dead-PID shift lock
  fs.writeFileSync(join(runsDir, '.nightwatch.lock'), 'pid-999999', 'utf8');

  // Local mock SonarQube Quality Gate server
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ projectStatus: { status: 'OK', conditions: [] } }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const result = await runNightShiftCli(
      ['--target', targetDir, '--runs-dir', runsDir, '--dry-run', '--max-cycles', '1', '--cooldown-ms', '0', '--json'],
      {
        ...process.env,
        SONAR_HOST_URL: `http://127.0.0.1:${port}`,
        SONAR_PROJECT_KEY: 'nightwatch-local-demo',
        SONAR_TOKEN: 'demo-token'
      }
    );
    assert.equal(result.status, 'COMPLETED');
    assert.equal(result.qualityGate, 'OK');
  } finally {
    server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
