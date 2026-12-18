import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rebuildShiftState } from '../src/handover-state.js';

const CLI = fileURLToPath(new URL('../src/nightshift-cli.js', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MOJIBAKE = /\u00e2\u20ac|\u00c3|\u00ef\u00bb\u00bf|\ufffd/;

test('rebuildShiftState restores items, failure counter and stop reason from a checkpoint', () => {
  const y = { bucket: 'YELLOW', targetFile: 'src/strings.js', rule: 'javascript:S2871', reason: 'file_missing' };
  const out = rebuildShiftState({
    'cycle-1-omega-triage': { ok: true },
    'cycle-1-tirion-patch': { applied: false, coffee: y },
    'cycle-1-sonarqube-gate': { qualityGate: 'OK' },
    'cycle-2-tirion-patch': { applied: false, coffee: y },
    'cycle-3-tirion-patch': { skipped: true, reason: 'CIRCUIT_BREAKER_TRIPPED' }
  });
  assert.strictEqual(out.coffeeItems.length, 2);
  assert.strictEqual(out.consecutiveFailures, 2);
  assert.strictEqual(out.stopReason, 'CIRCUIT_BREAKER_TRIPPED');
  assert.deepStrictEqual(rebuildShiftState({}), { coffeeItems: [], consecutiveFailures: 0, stopReason: 'COMPLETED_SHIFT' });
});

test('kill mid-shift + --resume keeps pre-crash items in MORNING_HANDOVER.md', { timeout: 90000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-resume-'));
  try {
    const runsDir = path.join(root, 'runs');
    const shiftId = 'kill-test';
    const args = ['--target', root, '--runs-dir', runsDir, '--shift-id', shiftId,
      '--dry-run', '--max-cycles', '4', '--step-delay-ms', '400', '--json'];
    const countCoffee = () => {
      try { return (fs.readFileSync(path.join(runsDir, shiftId, 'checkpoint.json'), 'utf8').match(/"coffee"/g) || []).length; }
      catch { return 0; }
    };

    const child = spawn(process.execPath, [CLI, ...args], { stdio: 'ignore' });
    let pre = 0;
    for (let i = 0; i < 200 && !pre; i += 1) { await sleep(100); pre = countCoffee(); }
    if (child.exitCode === null) { child.kill('SIGKILL'); await new Promise((r) => child.once('exit', r)); }
    pre = countCoffee();
    assert.ok(pre >= 1 && pre < 4, `expected a mid-shift kill, saw ${pre} checkpointed items`);

    const res = spawnSync(process.execPath, [CLI, ...args, '--resume'], { encoding: 'utf8' });
    assert.strictEqual(res.status, 0, res.stderr);
    const summary = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    assert.strictEqual(summary.coffeeItemCount, 4, 'pre-crash + post-resume items must both be present');
    assert.strictEqual(summary.stopReason, 'COMPLETED_SHIFT');
    assert.strictEqual(countCoffee(), 4);

    const md = fs.readFileSync(path.join(runsDir, shiftId, 'MORNING_HANDOVER.md'), 'utf8');
    assert.ok(md.includes('src/strings.js'));
    assert.ok(/x4/.test(md), 'handover should show the collapsed count of all 4 cycles (pre-crash included)');
    assert.ok(!MOJIBAKE.test(md));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});