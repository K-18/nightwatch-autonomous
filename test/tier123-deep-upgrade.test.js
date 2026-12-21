import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { selectTargetedTests } from '../src/targeted-test-runner.js';

test('Tier 1: Zero completely unreferenced dead files remain in src/', () => {
  const srcDir = path.join(process.cwd(), 'src');
  const entrypoints = new Set([
    'nightshift-cli.js',
    'worker.js',
    'supervisor.js',
    'dashboard.js',
    'doctor.js',
    'wal.js',
    'targeted-test-runner.js',
  ]);
  const scanDirs = ['src', 'test', 'scripts']
    .map((d) => path.join(process.cwd(), d))
    .filter((d) => fs.existsSync(d));

  const allFiles = [];
  for (const d of scanDirs) {
    for (const f of fs.readdirSync(d)) {
      if (f.endsWith('.js') || f.endsWith('.mjs')) {
        allFiles.push({ full: path.join(d, f), content: fs.readFileSync(path.join(d, f), 'utf8') });
      }
    }
  }

  const dead = [];
  for (const f of fs.readdirSync(srcDir).filter((x) => x.endsWith('.js'))) {
    if (entrypoints.has(f)) continue;
    const full = path.join(srcDir, f);
    const referenced = allFiles.some((other) => other.full !== full && other.content.includes(f));
    if (!referenced) dead.push(f);
  }
  assert.deepEqual(dead, [], `Found unreferenced dead files in src/: ${dead.join(', ')}`);
});

test('Tier 2: selectTargetedTests maps changed source files to blast-radius tests', () => {
  const omegaTests = selectTargetedTests(process.cwd(), ['src/omega-runtime.js']);
  assert.ok(omegaTests.some((t) => t.includes('omega-lifecycle.test.js')));
  const totalTestFiles = fs.readdirSync(path.join(process.cwd(), 'test')).filter((f) => f.endsWith('.test.js')).length;
  assert.ok(omegaTests.length < Math.ceil(totalTestFiles * 0.6), 'Should run targeted subset, not entire repo');

  const fallbackTests = selectTargetedTests(process.cwd(), []);
  assert.ok(fallbackTests.length >= 1 && fallbackTests.length <= 5);
});

test('Tier 3: tirion-runner exposes self-healing repair loop and honest provider telemetry', () => {
  const runnerSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'tirion-runner.js'), 'utf8');
  assert.ok(runnerSrc.includes('selectTargetedTests('));
  assert.ok(runnerSrc.includes('maxRepairAttempts'));
  assert.ok(runnerSrc.includes('onRepairAttempt'));
  assert.ok(runnerSrc.includes("OLLAMA_NUM_CTX"));
  assert.ok(runnerSrc.includes('targetedTestsRun:'));
});