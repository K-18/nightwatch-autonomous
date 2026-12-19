import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const runsDir = path.resolve('runs', '_ptp-proof-' + Date.now());
fs.mkdirSync(runsDir, { recursive: true });

function findCheckpoint() {
  const dirs = fs.readdirSync(runsDir).filter((d) => d.startsWith('shift-')).sort().reverse();
  if (!dirs.length) return null;
  const cpPath = path.join(runsDir, dirs[0], 'checkpoint.json');
  const logPath = path.join(runsDir, dirs[0], 'shift.log');
  if (!fs.existsSync(cpPath)) return null;
  return { dir: dirs[0], cpPath, logPath, data: JSON.parse(fs.readFileSync(cpPath, 'utf8')) };
}

console.log('[PTP-PROOF] 1. Starting 2-cycle shift (7 steps)...');
const child1 = spawn(process.execPath, [
  'src/nightshift-cli.js',
  '--runs-dir', runsDir,
  '--max-cycles', '2',
  '--cooldown-ms', '2500',
  '--dry-run'
], { stdio: 'inherit' });

await new Promise((resolve, reject) => {
  const timer = setInterval(() => {
    const found = findCheckpoint();
    if (found && (found.data.completedStepIds?.length || 0) >= 2) {
      clearInterval(timer);
      console.log(`[PTP-PROOF] 2. Pulling the plug! Killing PID ${child1.pid} at ${found.data.completedStepIds.length}/${found.data.totalSteps} steps...`);
      child1.kill('SIGKILL');
      resolve();
    }
  }, 250);
  child1.on('exit', () => { clearInterval(timer); resolve(); });
  setTimeout(() => { clearInterval(timer); child1.kill('SIGKILL'); reject(new Error('Timeout waiting for step 2')); }, 30000);
});

await new Promise((r) => setTimeout(r, 500));
const beforeResume = findCheckpoint();
if (!beforeResume) throw new Error('No checkpoint written before kill');
console.log(`[PTP-PROOF]    Saved checkpoint: ${beforeResume.data.completedStepIds.length}/${beforeResume.data.totalSteps} completed, status=${beforeResume.data.status}`);

console.log('[PTP-PROOF] 3. Resuming from checkpoint (--resume)...');
const exitCode = await new Promise((resolve) => {
  const child2 = spawn(process.execPath, [
    'src/nightshift-cli.js',
    '--resume',
    '--runs-dir', runsDir,
    '--cooldown-ms', '1000',
    '--dry-run'
  ], { stdio: 'inherit' });
  child2.on('exit', resolve);
});

const afterResume = findCheckpoint();
const logText = fs.readFileSync(afterResume.logPath, 'utf8');
const skippedMatches = logText.match(/already_completed=true/g) || [];
const hasResumed = /RESUMED shift=/.test(logText);

if (exitCode !== 0) throw new Error(`Resume exited with code ${exitCode}`);
if (afterResume.data.status !== 'COMPLETED') throw new Error(`Expected COMPLETED, got ${afterResume.data.status}`);
if (afterResume.data.totalSteps !== beforeResume.data.totalSteps) {
  throw new Error(`totalSteps mutated: ${beforeResume.data.totalSteps} -> ${afterResume.data.totalSteps}`);
}
if ((afterResume.data.restartsCount || 0) < 1 || !hasResumed) {
  throw new Error('Missing RESUMED log or restartsCount increment');
}
if (skippedMatches.length < beforeResume.data.completedStepIds.length) {
  throw new Error(`Expected at least ${beforeResume.data.completedStepIds.length} skipped steps, saw ${skippedMatches.length}`);
}

console.log(`[PTP-PROOF] PASS: Resumed ${afterResume.dir} | restarts=${afterResume.data.restartsCount} | skipped=${skippedMatches.length} | final=${afterResume.data.completedStepIds.length}/${afterResume.data.totalSteps}`);
fs.rmSync(runsDir, { recursive: true, force: true });
