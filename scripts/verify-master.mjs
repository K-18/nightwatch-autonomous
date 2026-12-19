import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function runStep(label, cmd, args) {
  console.log(`\n=== [MASTER] ${label} ===`);
  const isWinNpm = process.platform === 'win32' && cmd === 'npm';
  const res = spawnSync(isWinNpm ? (process.env.ComSpec || 'cmd.exe') : cmd, isWinNpm ? ['/d', '/s', '/c', 'npm', ...args] : args, {
    cwd: process.cwd(),
    stdio: 'inherit'
  });
  if (res.status !== 0) {
    throw new Error(`Step failed (${res.status}): ${label}`);
  }
}

// 1. Native @future-agi/omega-* proof
runStep('1/5 Native @future-agi/omega-* Runtime Proof', process.execPath, ['scripts/verify-omega-native.mjs']);

// 2. Live multi-file dirty-tree repair proof
runStep('2/5 Live Multi-File Isolated-Worktree Repair', process.execPath, ['scripts/run-live-multifile-shift.mjs']);

// 3. Hard-kill SIGKILL pull-the-plug proof
runStep('3/5 Hard-Kill SIGKILL Pull-the-Plug Recovery', process.execPath, ['scripts/verify-pull-the-plug.mjs']);

// 4. Unified spine shift + Async CI Gate + SHA-256 receipt verification
const tmpRuns = path.resolve('runs', `_master-spine-${Date.now()}`);
fs.mkdirSync(tmpRuns, { recursive: true });
try {
  runStep('4/5 Unified Spine Shift + Async CI Gate + 3-Tier Night Crew', process.execPath, [
    'src/nightshift-cli.js',
    '--target', process.cwd(),
    '--runs-dir', tmpRuns,
    '--max-cycles', '1',
    '--cooldown-ms', '1000',
    '--test-cmd', 'node --test test/omega-native.test.js',
    '--dry-run'
  ]);

  const shiftDir = fs.readdirSync(tmpRuns).filter((d) => d.startsWith('shift-')).sort().reverse()[0];
  if (!shiftDir) throw new Error('No shift directory created by unified spine');
  const fullShift = path.join(tmpRuns, shiftDir);
  for (const required of ['checkpoint.json', 'shift.log', 'omega-workflow.json', 'tiers-report.json', 'spine-receipt.json']) {
    if (!fs.existsSync(path.join(fullShift, required))) {
      throw new Error(`Missing required spine artifact: ${required}`);
    }
  }
  const receipt = JSON.parse(fs.readFileSync(path.join(fullShift, 'spine-receipt.json'), 'utf8'));
  if (!receipt.sha256 || receipt.asyncGate?.status !== 'PASSED') {
    throw new Error(`Invalid spine-receipt.json: ${JSON.stringify(receipt)}`);
  }
  console.log(`[MASTER] Verified spine-receipt.json | sha256=${receipt.sha256.slice(0, 16)}... | asyncGate=${receipt.asyncGate.status}`);
} finally {
  fs.rmSync(tmpRuns, { recursive: true, force: true });
}

// 5. Full unit suite + judge:audit
runStep('5/5 New Integration Tests + Judge Audit', process.execPath, [
  '--test',
  'test/omega-native.test.js',
  'test/night-crew-tiers.test.js',
  'test/tiers-loop-integration.test.js',
  'test/async-ci-gate.test.js'
]);
runStep('5b/5 Final npm run judge:audit', 'npm', ['run', 'judge:audit']);

console.log('\n======================================================');
console.log('  MASTER VERIFICATION PASSED: ALL 5 TIERS VERIFIED');
console.log('======================================================');