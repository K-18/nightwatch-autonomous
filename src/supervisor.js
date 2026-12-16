import { spawn } from 'node:child_process';
import { resolve, fileURLToPath, pathToFileURL } from 'node:url';
import { appendWal, DEFAULT_STATE_DIR } from './wal.js';

const RECYCLE_EXIT_CODE = 75;
const DEFAULT_MAX_CYCLES = 5;
const DEFAULT_COOLDOWN_MS = 10000;
const DEFAULT_MAX_FAILURES = 3;

/**
 * Spawns the NightWatch worker process.
 * @returns {import('node:child_process.ChildProcess')}
 */
function spawnWorker() {
  const workerPath = resolve(process.cwd(), 'src/worker.js');
  return spawn(process.execPath, [workerPath, '--once'], {
    stdio: 'inherit',
    env: process.env
  });
}

/**
 * Bounded autonomous supervisor loop with circuit breaker and cooldown.
 * @param {object} options
 */
export function startBoundedSupervisor(options = {}) {
  const maxCycles = options.maxCycles ?? DEFAULT_MAX_CYCLES;
  const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  const maxFailures = options.maxFailures ?? DEFAULT_MAX_FAILURES;
  const stateDir = options.stateDir ?? DEFAULT_STATE_DIR;

  let cycleCount = 0;
  let consecutiveFailures = 0;
  let isShuttingDown = false;

  appendWal(stateDir, 'SUPERVISOR_START', { maxCycles, maxFailures });

  function runNextCycle() {
    if (isShuttingDown || cycleCount >= maxCycles) {
      console.log(`Supervisor completed bounded run (${cycleCount}/${maxCycles} cycles). Exiting cleanly.`);
      appendWal(stateDir, 'SUPERVISOR_COMPLETE', { cycleCount });
      process.exit(0);
    }

    if (consecutiveFailures >= maxFailures) {
      console.error(`Circuit breaker tripped after ${consecutiveFailures} consecutive failures. Halting supervisor.`);
      appendWal(stateDir, 'SUPERVISOR_CIRCUIT_TRIPPED', { consecutiveFailures });
      process.exit(1);
    }

    cycleCount += 1;
    console.log(`\n--- Supervisor Cycle ${cycleCount} of ${maxCycles} ---`);
    appendWal(stateDir, 'SUPERVISOR_HEARTBEAT', { cycleCount });

    const child = spawnWorker();

    child.on('exit', (code, signal) => {
      if (isShuttingDown) {
        return;
      }

      if (code === 0) {
        consecutiveFailures = 0;
        console.log(`Worker cycle ${cycleCount} completed successfully. Cooling down for ${cooldownMs}ms...`);
        setTimeout(runNextCycle, cooldownMs);
      } else if (code === RECYCLE_EXIT_CODE) {
        consecutiveFailures = 0;
        console.log('Worker signaled health recycle (75). Respawning immediately...');
        setImmediate(runNextCycle);
      } else {
        consecutiveFailures += 1;
        console.error(`Worker exited with code ${code} (signal: ${signal}). Consecutive failures: ${consecutiveFailures}. Cooldown ${cooldownMs}ms...`);
        setTimeout(runNextCycle, cooldownMs);
      }
    });

    child.on('error', (err) => {
      if (isShuttingDown) {
        return;
      }
      consecutiveFailures += 1;
      console.error('Failed to spawn worker:', err.message);
      setTimeout(runNextCycle, cooldownMs);
    });
  }

  const handleSignal = (signal) => {
    isShuttingDown = true;
    console.log(`\nSupervisor received ${signal}, shutting down gracefully...`);
    appendWal(stateDir, 'SUPERVISOR_SHUTDOWN', { signal });
    process.exit(0);
  };

  process.once('SIGINT', () => handleSignal('SIGINT'));
  process.once('SIGTERM', () => handleSignal('SIGTERM'));

  runNextCycle();
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
