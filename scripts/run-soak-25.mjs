import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { verifyTelemetryChain } from '../src/omega-crew/state-authority.js';
import { verifyShiftEvidenceBundle } from '../src/omega-crew/merkle-proof.js';
import { inspectWorktrees } from '../src/omega-crew/worktree-hygiene.js';

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function waitForCycles(ckptPath, targetCount, timeoutMs) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const ckpt = readJsonSafe(ckptPath);
      if (ckpt && Array.isArray(ckpt.completedCycles) && ckpt.completedCycles.length >= targetCount) {
        clearInterval(timer);
        resolve(ckpt);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Timeout waiting for ${targetCount} completed cycles in soak test`));
      }
    }, 300);
  });
}

async function runPhaseUntilKill(args, env, ckptPath, killAtCycle, timeoutMs) {
  const child = spawn(process.execPath, ['scripts/run-6h-shift.mjs', ...args], { env, stdio: 'inherit' });
  const exitPromise = new Promise((r) => child.once('exit', (code, signal) => r({ code, signal })));
  try {
    const ckpt = await waitForCycles(ckptPath, killAtCycle, timeoutMs);
    console.log(`\n[SOAK-25] Injecting OS SIGKILL on PID ${child.pid} at Cycle ${ckpt.completedCycles.length}/25 (runId=${ckpt.omegaDurableRunId})...`);
    child.kill('SIGKILL');
    const exitInfo = await exitPromise;
    return { ckpt, exitInfo };
  } catch (err) {
    child.kill('SIGKILL');
    await exitPromise;
    throw err;
  }
}

const outDir = path.resolve('runs', '_soak-25-' + Date.now());
fs.mkdirSync(outDir, { recursive: true });
const ckptPath = path.join(outDir, 'checkpoint.json');
const logPath = path.join(outDir, 'shift.log');
const telemetryPath = path.join(outDir, 'telemetry.jsonl');
const merklePath = path.join(outDir, 'merkle-seal.json');

const baseEnv = {
  ...process.env,
  NIGHTWATCH_OUT_DIR: outDir,
  NIGHTWATCH_CYCLES: '25',
  NIGHTWATCH_INTERVAL_MS: '150',
  NIGHTWATCH_SKIP_LIVE_REPAIR: '1',
  NIGHTWATCH_SKIP_HANDOVER: '1'
};

let passed = false;
try {
  const wtBefore = inspectWorktrees(process.cwd());
  console.log('[SOAK-25] Phase 1/3: Starting fresh 25-cycle native Omega v1.5.0 shift -> SIGKILL after Cycle 5...');
  const p1 = await runPhaseUntilKill(['--fresh'], baseEnv, ckptPath, 5, 480000);
  const durableRunId = p1.ckpt.omegaDurableRunId;

  console.log('\n[SOAK-25] Phase 2/3: Zero-flag resume from FileDurableRunStore -> SIGKILL after Cycle 15...');
  const p2 = await runPhaseUntilKill([], baseEnv, ckptPath, 15, 900000);
  if (p2.ckpt.omegaDurableRunId !== durableRunId) {
    throw new Error(`Durable run ID drifted on restart #1: ${durableRunId} -> ${p2.ckpt.omegaDurableRunId}`);
  }

  console.log('\n[SOAK-25] Phase 3/3: Second zero-flag resume -> completing Cycles 16..25...');
  const exit3 = await new Promise((resolve) => {
    const child3 = spawn(process.execPath, ['scripts/run-6h-shift.mjs'], { env: baseEnv, stdio: 'inherit' });
    child3.once('exit', resolve);
  });
  if (exit3 !== 0) {
    throw new Error(`Phase 3 exited with status ${exit3}`);
  }

  const finalCkpt = readJsonSafe(ckptPath);
  const logText = fs.readFileSync(logPath, 'utf8');
  const chain = verifyTelemetryChain(telemetryPath);
  const merkleSeal = readJsonSafe(merklePath);
  const merkleCheck = verifyShiftEvidenceBundle(merkleSeal);
  const wtAfter = inspectWorktrees(process.cwd());

  const expectedCycles = Array.from({ length: 25 }, (_, i) => i + 1);
  if (finalCkpt?.status !== 'COMPLETED') throw new Error(`Expected COMPLETED, got ${finalCkpt?.status}`);
  if (finalCkpt.omegaDurableRunId !== durableRunId) throw new Error('Durable run ID drifted on restart #2');
  if (JSON.stringify(finalCkpt.completedCycles) !== JSON.stringify(expectedCycles)) {
    throw new Error(`Cycle ledger mismatch: ${JSON.stringify(finalCkpt.completedCycles)}`);
  }
  if (finalCkpt.restarts !== 2) throw new Error(`Expected restarts=2, got ${finalCkpt.restarts}`);
  if (!logText.includes('SKIPPED_BY_OMEGA_DURABLE_STORE')) throw new Error('Missing durable-store skip logs');
  if (!chain.ok || chain.status !== 'VERIFIED' || chain.count !== 25) {
    throw new Error(`Telemetry chain verification failed: ${JSON.stringify(chain)}`);
  }
  if (!merkleCheck.ok) throw new Error(`Merkle seal verification failed: ${JSON.stringify(merkleCheck)}`);
  if (wtAfter.activeCount > wtBefore.activeCount) {
    throw new Error(`Worktree leak detected: ${wtBefore.activeCount} -> ${wtAfter.activeCount}`);
  }

  passed = true;
  console.log(`\n[SOAK-25] PASS: 25/25 cycles | restarts=2 | runId=${durableRunId} | chain=VERIFIED(${chain.headHash.slice(0, 12)}) | merkle=${merkleCheck.root.slice(0, 12)} | worktrees=${wtAfter.activeCount}`);
} finally {
  if (passed) {
    fs.rmSync(outDir, { recursive: true, force: true });
  } else {
    console.error(`[SOAK-25] Preserved failed soak directory for forensics: ${outDir}`);
  }
}
