import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  createOmega,
  tool,
  defineWorkflow,
  toolStep,
  FileWorkflowRunStore,
  createWorkflowCheckpointer
} from '@future-agi/omega-core';

const STATE_DIR = path.resolve('.nightwatch-judge-demo');
const STORE_FILE = path.join(STATE_DIR, 'wf-runs.json');
const META_FILE = path.join(STATE_DIR, 'phase-meta.json');
const THREAD_ID = 'judge-pull-the-plug-thread';
const SCHEMA = { type: 'object', additionalProperties: true };

function ensureStateDir() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
}

function readMeta() {
  if (!fs.existsSync(META_FILE)) return { totalCounts: { s1: 0, s2: 0, s3: 0, s4: 0, s5: 0 }, phase1Pid: null };
  return JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
}

function writeMeta(meta) {
  ensureStateDir();
  fs.writeFileSync(META_FILE, JSON.stringify(meta, null, 2) + '\n', 'utf8');
}

function buildWorkflow(phaseCounts, pauseMidStep3) {
  const mkTool = (key, name, label, extraFn) => tool({
    name,
    description: label,
    inputSchema: SCHEMA,
    execute: async () => {
      phaseCounts[key] += 1;
      console.log(`  [STEP ${key.toUpperCase()}] ${label} (PID=${process.pid})`);
      if (extraFn) await extraFn();
      return { step: key, label, pid: process.pid, ok: true };
    }
  });

  const t1 = mkTool('s1', 'sonar_scout', 'Scan SonarCloud & Tier-1 deterministic guardrails');
  const t2 = mkTool('s2', 'omega_triage', 'Prepare isolated git worktree & Tirion repair contract');
  const t3 = mkTool('s3', 'tirion_worktree_verify', 'Verify bounded Tirion repair in isolated worktree', async () => {
    if (!pauseMidStep3) return;
    console.log('');
    console.log(`[PHASE 1] Omega checkpoints saved to disk: ${path.relative(process.cwd(), STORE_FILE)}`);
    console.log(`READY_FOR_KILL PID=${process.pid}`);
    console.log('>>> Pull the plug NOW: press Ctrl+C, close this terminal, or run in another pane:');
    console.log(`    Windows:     Stop-Process -Id ${process.pid} -Force`);
    console.log(`    Linux/macOS: kill -9 ${process.pid}`);
    console.log('>>> Then run `npm run demo:pull-the-plug` again to watch Omega resume with 0 repeated steps.');
    await new Promise(() => {
      setInterval(() => {}, 60_000);
    });
  });
  const t4 = mkTool('s4', 'sonar_quality_gate', 'Verify SonarCloud A/A/A gate & unit tests');
  const t5 = mkTool('s5', 'morning_handover', 'Seal 35-leaf Merkle receipt & NightWatch Daily handover');

  const wf = defineWorkflow({
    id: 'nightwatch-judge-pull-the-plug',
    name: 'nightwatch-judge-pull-the-plug',
    steps: [toolStep('s1', t1), toolStep('s2', t2), toolStep('s3', t3), toolStep('s4', t4), toolStep('s5', t5)]
  });
  return { wf, tools: [t1, t2, t3, t4, t5] };
}

function printSummary(phaseCounts, meta) {
  console.log('');
  console.log('=== PULL-THE-PLUG RECOVERY PROOF ===');
  console.log(`  Phase 1 Killed PID        : ${meta.phase1Pid}`);
  console.log(`  Phase 2 Resume PID        : ${process.pid}`);
  console.log(`  Step 1 (sonar_scout)      : phase2=${phaseCounts.s1} (SKIPPED from Omega disk checkpoint)`);
  console.log(`  Step 2 (omega_triage)     : phase2=${phaseCounts.s2} (SKIPPED from Omega disk checkpoint)`);
  console.log(`  Step 3 (tirion_verify)    : phase2=${phaseCounts.s3} (resumed cleanly)`);
  console.log(`  Step 4 (sonar_gate)       : phase2=${phaseCounts.s4} (passed)`);
  console.log(`  Step 5 (morning_handover) : phase2=${phaseCounts.s5} (sealed)`);
  if (phaseCounts.s1 !== 0 || phaseCounts.s2 !== 0 || phaseCounts.s3 !== 1 || phaseCounts.s4 !== 1 || phaseCounts.s5 !== 1) {
    throw new Error(`Unexpected resume step counts: ${JSON.stringify(phaseCounts)}`);
  }
  console.log('PULL-THE-PLUG VERIFIED: 0 REPEATED COMPLETED STEPS (REAL OMEGA FILEWORKFLOWRUNSTORE)');
  fs.rmSync(STATE_DIR, { recursive: true, force: true });
}

async function runInteractivePhase() {
  ensureStateDir();
  const store = new FileWorkflowRunStore(STORE_FILE);
  const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync' });
  const existing = await store.listByThread(THREAD_ID);
  const lastRec = existing.at(-1);
  const hasCheckpoint = Boolean(lastRec?.run?.checkpoints?.length >= 2);
  const phaseCounts = { s1: 0, s2: 0, s3: 0, s4: 0, s5: 0 };

  if (!hasCheckpoint) {
    console.log(`[PHASE 1] Starting real Omega workflow in OS PID=${process.pid}...`);
    writeMeta({ totalCounts: { s1: 1, s2: 1, s3: 0, s4: 0, s5: 0 }, phase1Pid: process.pid });
    const { wf, tools } = buildWorkflow(phaseCounts, true);
    const app = createOmega({ tools });
    await app.runWorkflow(wf, { shift: 'judge-demo' }, { threadId: THREAD_ID, checkpointer });
    return;
  }

  const meta = readMeta();
  console.log(`[PHASE 2] Detected Omega disk checkpoint from killed PID=${meta.phase1Pid}.`);
  console.log(`[PHASE 2] Resuming in brand-new OS PID=${process.pid} (skipping finished steps)...`);
  const { wf, tools } = buildWorkflow(phaseCounts, false);
  const app = createOmega({ tools });
  const resumed = await app.resumeWorkflow(wf, { shift: 'judge-demo' }, {
    checkpoint: lastRec.run.checkpoints.at(-1),
    previousSteps: lastRec.run.steps,
    previousCheckpoints: lastRec.run.checkpoints
  });
  if (resumed.status !== 'succeeded') {
    throw new Error(`Omega resume did not succeed: ${resumed.status}`);
  }
  printSummary(phaseCounts, meta);
}

async function runAutoVerification() {
  fs.rmSync(STATE_DIR, { recursive: true, force: true });
  const scriptPath = path.resolve('scripts/demo-pull-the-plug.mjs');
  console.log('[AUTO PULL-THE-PLUG] Spawning Phase 1 worker process...');
  const p1 = spawn(process.execPath, [scriptPath], { stdio: ['ignore', 'pipe', 'pipe'] });
  let p1Out = '';
  let killedPid = null;

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { p1.kill('SIGKILL'); reject(new Error('Phase 1 timed out')); }, 15000);
    p1.stdout.on('data', (chunk) => {
      const txt = String(chunk);
      p1Out += txt;
      process.stdout.write(txt);
      const m = /READY_FOR_KILL PID=(\d+)/.exec(p1Out);
      if (m && !killedPid) {
        killedPid = Number(m[1]);
        console.log(`\n[AUTO PULL-THE-PLUG] Sending real OS SIGKILL to worker PID=${killedPid}...`);
        p1.kill('SIGKILL');
      }
    });
    p1.stderr.on('data', (chunk) => process.stderr.write(chunk));
    p1.on('exit', () => { clearTimeout(timer); resolve(); });
  });

  if (!killedPid) throw new Error('Phase 1 never reached READY_FOR_KILL');
  console.log('[AUTO PULL-THE-PLUG] Phase 1 terminated. Spawning fresh Phase 2 OS process...\n');

  const exitCode = await new Promise((resolve) => {
    const p2 = spawn(process.execPath, [scriptPath], { stdio: 'inherit' });
    p2.on('exit', (code) => resolve(code ?? 1));
  });
  if (exitCode !== 0) throw new Error(`Phase 2 failed with exit code ${exitCode}`);
}

const args = new Set(process.argv.slice(2));
if (args.has('--reset')) {
  fs.rmSync(STATE_DIR, { recursive: true, force: true });
  console.log('[RESET] Cleared .nightwatch-judge-demo state.');
} else if (args.has('--auto')) {
  await runAutoVerification();
} else {
  await runInteractivePhase();
}