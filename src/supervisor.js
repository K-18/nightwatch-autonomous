import { spawn } from 'node:child_process';
import { resolve, fileURLToPath } from 'node:url';

const RECYCLE_EXIT_CODE = 75;
const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;

/**
 * Spawns the NightWatch worker process.
 * @returns {import('node:child_process.ChildProcess')}
 */
function spawnWorker() {
  const workerPath = resolve(process.cwd(), 'src/worker.js');
  return spawn(process.execPath, [workerPath], {
    stdio: 'inherit',
    env: process.env
  });
}

/**
 * Main supervisor loop.
 */
export function startSupervisor() {
  let backoffMs = INITIAL_BACKOFF_MS;
  let isShuttingDown = false;

  function runLoop() {
    if (isShuttingDown) {
      return;
    }

    const child = spawnWorker();

    child.on('exit', (code, signal) => {
      if (isShuttingDown) {
        return;
      }

      if (code === 0) {
        console.log('Worker exited cleanly with code 0.');
        process.exit(0);
      } else if (code === RECYCLE_EXIT_CODE) {
        console.log('Worker signaled health recycle (exit code 75). Respawning immediately...');
        backoffMs = INITIAL_BACKOFF_MS;
        setImmediate(runLoop);
      } else {
        console.error(`Worker crashed with code ${code} (signal: ${signal}). Respawning in ${backoffMs}ms...`);
        setTimeout(() => {
          backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
          runLoop();
        }, backoffMs);
      }
    });

    child.on('error', (err) => {
      if (isShuttingDown) {
        return;
      }
      console.error('Failed to start worker process:', err.message);
      setTimeout(() => {
        backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
        runLoop();
      }, backoffMs);
    });
  }

  const handleSignal = (signal) => {
    isShuttingDown = true;
    console.log(`\nSupervisor received ${signal}, shutting down...`);
    process.exit(0);
  };

  process.once('SIGINT', () => handleSignal('SIGINT'));
  process.once('SIGTERM', () => handleSignal('SIGTERM'));

  console.log('Starting NightWatch supervisor...');
  runLoop();
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectRun || process.argv[1]?.endsWith('supervisor.js')) {
  startSupervisor();
}
