import { existsSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import {
  acquireLock,
  releaseLock,
  verifyLedger,
  appendWal,
  writeCheckpoint,
  DEFAULT_STATE_DIR
} from './wal.js';
import { startHealthMonitor } from './health-monitor.js';
import { assertSafePath, computeTestSeal } from './security.js';
import { testNightlyIntegration } from './git-ops.js';

/**
 * Discovers test files in the target repository directory.
 * @param {string} targetRepo
 * @returns {string[]}
 */
function findTestFiles(targetRepo) {
  const testDir = join(targetRepo, 'test');
  if (!existsSync(testDir)) {
    return [];
  }
  return readdirSync(testDir)
    .filter(file => file.endsWith('.test.js') || file.endsWith('.spec.js'))
    .map(file => join(testDir, file));
}

/**
 * Performs a single dry-run maintenance cycle against the target repository.
 * @param {string} stateDir
 * @param {string} targetRepo
 * @returns {object} Cycle execution summary.
 */
export function runWorkerCycle(stateDir, targetRepo) {
  appendWal(stateDir, 'CYCLE_START', { targetRepo, timestamp: new Date().toISOString() });

  const testFiles = findTestFiles(targetRepo);
  let sealResult = null;
  if (testFiles.length > 0) {
    sealResult = computeTestSeal(testFiles);
    appendWal(stateDir, 'TEST_SEAL_VERIFIED', { fileCount: testFiles.length, seal: sealResult.seal });
  }

  const gitCheck = existsSync(join(targetRepo, '.git'))
    ? testNightlyIntegration(targetRepo)
    : { canMerge: true, skipped: true, message: 'Non-git workspace target' };

  appendWal(stateDir, 'CYCLE_COMPLETE', {
    targetRepo,
    status: 'SUCCESS',
    testFilesScanned: testFiles.length,
    gitCheck
  });

  const checkpoint = {
    status: 'HEALTHY',
    targetRepo,
    lastCycleCompletedAt: new Date().toISOString(),
    testSeal: sealResult?.seal ?? null
  };
  writeCheckpoint(stateDir, checkpoint);

  return { targetRepo, testFilesScanned: testFiles.length, gitCheck };
}

/**
 * Registers signal and exit handlers to ensure lock release.
 * @param {string} stateDir
 * @param {{ stop: () => void }} monitor
 */
function registerCleanupHandlers(stateDir, monitor) {
  const cleanup = () => {
    monitor.stop();
    releaseLock(stateDir);
  };

  process.once('exit', cleanup);
  process.once('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.once('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });
}

/**
 * Worker main entry point.
 */
export function main() {
  const stateDir = DEFAULT_STATE_DIR;
  acquireLock(stateDir);

  const ledger = verifyLedger(stateDir);
  if (!ledger.valid) {
    appendWal(stateDir, 'LEDGER_TAMPER_DETECTED', { error: ledger.error });
    console.error(`Ledger verification failed: ${ledger.error}`);
    releaseLock(stateDir);
    process.exit(1);
  }

  const monitor = startHealthMonitor({ stateDir });
  registerCleanupHandlers(stateDir, monitor);

  const targetPathRaw = process.env.TARGET_REPO_PATH || './sample-workspace';
  const targetRepo = assertSafePath(process.cwd(), targetPathRaw);

  runWorkerCycle(stateDir, targetRepo);

  const isOnce = process.argv.includes('--once');
  if (isOnce) {
    monitor.stop();
    releaseLock(stateDir);
    console.log('NightWatch worker cycle completed successfully.');
    process.exit(0);
  }

  // Multi-cycle loop when not --once
  const interval = setInterval(() => {
    try {
      runWorkerCycle(stateDir, targetRepo);
    } catch (err) {
      appendWal(stateDir, 'CYCLE_ERROR', { error: err.message });
      console.error('Cycle error:', err.message);
    }
  }, 30_000);

  if (interval.unref) {
    interval.unref();
  }
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isDirectRun || process.argv[1]?.endsWith('worker.js')) {
  main();
}
