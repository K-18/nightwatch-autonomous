import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { verifyTelemetryChain } from '../src/omega-crew/state-authority.js';

function waitForCondition(checkFn, timeoutMs, intervalMs = 250) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const value = checkFn();
      if (value) {
        clearInterval(timer);
        resolve(value);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Timeout waiting for pull-the-plug checkpoint condition'));
      }
    }, intervalMs);
  });
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function verifyLegacySpinePullThePlug() {
  const runsDir = path.resolve('runs', '_ptp-proof-' + Date.now());
  fs.mkdirSync(runsDir, { recursive: true });
  const findCheckpoint = () => {
    const dirs = fs.readdirSync(runsDir).filter((d) => d.startsWith('shift-')).sort().reverse();
    if (!dirs.length) return null;
    const cpPath = path.join(runsDir, dirs[0], 'checkpoint.json');
    const logPath = path.join(runsDir, dirs[0], 'shift.log');
    const data = readJsonSafe(cpPath);
    return data ? { dir: dirs[0], cpPath, logPath, data } : null;
  };

  try {
    console.log('[PTP-PROOF 1/2] Legacy Spine: Starting 2-cycle shift (7 steps)...');
    const child1 = spawn(process.execPath, [
      'src/nightshift-cli.js',
      '--runs-dir', runsDir,
      '--max-cycles', '2',
      '--cooldown-ms', '2500',
      '--dry-run'
    ], { stdio: 'inherit' });

    const exit1 = new Promise((r) => child1.once('exit', r));
    const ready = await waitForCondition(() => {
      const found = findCheckpoint();
      return found && (found.data.completedStepIds?.length || 0) >= 2 ? found : null;
    }, 30000);

    console.log(`[PTP-PROOF 1/2] Pulling the plug! SIGKILL PID ${child1.pid} at ${ready.data.completedStepIds.length}/${ready.data.totalSteps} steps...`);
    child1.kill('SIGKILL');
    await exit1;

    const beforeResume = findCheckpoint();
    if (!beforeResume) throw new Error('No legacy checkpoint written before kill');

    const exitCode = await new Promise((resolve) => {
      const child2 = spawn(process.execPath, [
        'src/nightshift-cli.js',
        '--resume',
        '--runs-dir', runsDir,
        '--cooldown-ms', '1000',
        '--dry-run'
      ], { stdio: 'inherit' });
      child2.once('exit', resolve);
    });

    const afterResume = findCheckpoint();
    const logText = fs.readFileSync(afterResume.logPath, 'utf8');
    const skippedMatches = logText.match(/already_completed=true/g) || [];
    if (exitCode !== 0 || afterResume.data.status !== 'COMPLETED') {
      throw new Error(`Legacy resume failed: exit=${exitCode} status=${afterResume.data.status}`);
    }
    if ((afterResume.data.restartsCount || 0) < 1 || !/RESUMED shift=/.test(logText)) {
      throw new Error('Legacy resume missing RESUMED log or restartsCount increment');
    }
    if (skippedMatches.length < beforeResume.data.completedStepIds.length) {
      throw new Error(`Expected >=${beforeResume.data.completedStepIds.length} skipped steps, saw ${skippedMatches.length}`);
    }

    console.log(`[PTP-PROOF 1/2] PASS Legacy Spine: ${afterResume.dir} | restarts=${afterResume.data.restartsCount} | skipped=${skippedMatches.length} | final=${afterResume.data.completedStepIds.length}/${afterResume.data.totalSteps}`);
  } finally {
    fs.rmSync(runsDir, { recursive: true, force: true });
  }
}

async function verifyNativeOmegaPullThePlug() {
  const outDir = path.resolve('runs', '_ptp-omega-' + Date.now());
  fs.mkdirSync(outDir, { recursive: true });
  const ckptPath = path.join(outDir, 'checkpoint.json');
  const logPath = path.join(outDir, 'shift.log');
  const telemetryPath = path.join(outDir, 'telemetry.jsonl');
  const baseEnv = {
    ...process.env,
    NIGHTWATCH_OUT_DIR: outDir,
    NIGHTWATCH_CYCLES: '2',
    NIGHTWATCH_SKIP_LIVE_REPAIR: '1',
    NIGHTWATCH_SKIP_HANDOVER: '1'
  };

  try {
    console.log('\n[PTP-PROOF 2/2] Native Omega v1.5.0 Crew: Starting 2-cycle run-6h-shift.mjs (--fresh)...');
    const child1 = spawn(process.execPath, ['scripts/run-6h-shift.mjs', '--fresh'], {
      env: { ...baseEnv, NIGHTWATCH_INTERVAL_MS: '8000' },
      stdio: 'inherit'
    });
    const exit1 = new Promise((r) => child1.once('exit', r));

    const preKill = await waitForCondition(() => {
      const ckpt = readJsonSafe(ckptPath);
      return ckpt && Array.isArray(ckpt.completedCycles) && ckpt.completedCycles.length >= 1 ? ckpt : null;
    }, 240000);

    console.log(`[PTP-PROOF 2/2] Pulling the plug! SIGKILL PID ${child1.pid} after Cycle ${preKill.completedCycles.join(',')} (runId=${preKill.omegaDurableRunId})...`);
    child1.kill('SIGKILL');
    await exit1;

    console.log('[PTP-PROOF 2/2] Re-running scripts/run-6h-shift.mjs with ZERO flags (auto-resume from FileDurableRunStore)...');
    const exitCode2 = await new Promise((resolve) => {
      const child2 = spawn(process.execPath, ['scripts/run-6h-shift.mjs'], {
        env: { ...baseEnv, NIGHTWATCH_INTERVAL_MS: '500' },
        stdio: 'inherit'
      });
      child2.once('exit', resolve);
    });

    const postResume = readJsonSafe(ckptPath);
    const logText = fs.readFileSync(logPath, 'utf8');
    const chain = verifyTelemetryChain(telemetryPath);

    if (exitCode2 !== 0 || postResume?.status !== 'COMPLETED') {
      throw new Error(`Omega zero-flag resume failed: exit=${exitCode2} status=${postResume?.status}`);
    }
    if (postResume.omegaDurableRunId !== preKill.omegaDurableRunId) {
      throw new Error('Omega resume created a new durableRunId instead of hydrating the prior shift');
    }
    if ((postResume.restarts || 0) < 1 || !logText.includes('SKIPPED_BY_OMEGA_DURABLE_STORE')) {
      throw new Error('Missing Omega FileDurableRunStore skip or restart counter');
    }
    if (!chain.ok || chain.status !== 'VERIFIED' || chain.count !== 2) {
      throw new Error(`Hash-chained telemetry verification failed: ${JSON.stringify(chain)}`);
    }

    console.log(`[PTP-PROOF 2/2] PASS Native Omega v1.5.0: runId=${postResume.omegaDurableRunId} | restarts=${postResume.restarts} | cycles=${postResume.completedCycles.length}/2 | chain=${chain.status}(${chain.headHash.slice(0, 12)})`);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
}

await verifyLegacySpinePullThePlug();
await verifyNativeOmegaPullThePlug();
console.log('[PTP-PROOF] ALL PULL-THE-PLUG PROOFS PASSED (Legacy Spine + Native Omega v1.5.0 + SHA-256 Telemetry Chain)');
