import { existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { fetchSonarIssues } from './sonarqube.js';
import { runTirionTaskInWorktree } from './tirion-runner.js';
import { applyFix } from './fixer.js';
import { publishPullRequest, isBranchOrPROpen } from './pr-publisher.js';

/**
 * Discovers test files in the target repository directory.
 * @param {string} targetRepo
 * @returns {string[]}
 */
function findTestFiles(targetRepo) {
  const testDir = join(targetRepo, 'test');
  const sampleTestDir = join(targetRepo, 'sample-workspace', 'test');
  const files = [];

  for (const d of [testDir, sampleTestDir]) {
    if (existsSync(d)) {
      try {
        const entries = readdirSync(d);
        for (const entry of entries) {
          if (entry.endsWith('.test.js') || entry.endsWith('.spec.js')) {
            files.push(join(d, entry));
          }
        }
      } catch {}
    }
  }
  return files;
}

/**
 * Discovers real tasks (failing tests or SonarQube issues).
 * @param {string} targetRepo
 * @returns {Promise<{ taskType: string, description: string, details: unknown }[]>}
 */
async function discoverRealTasks(targetRepo) {
  const tasks = [];

  const sonarResult = await fetchSonarIssues();
  if (sonarResult.connected && sonarResult.issues.length > 0) {
    for (const issue of sonarResult.issues.slice(0, 3)) {
      tasks.push({
        taskType: 'SONAR_ISSUE',
        description: 'Fix SonarQube issue: ' + (issue.message || issue.key),
        details: issue
      });
    }
  }

  const testFiles = findTestFiles(targetRepo);
  if (testFiles.length > 0) {
    tasks.push({
      taskType: 'TEST_SUITE_AUDIT',
      description: 'Audit and maintain test suite across ' + testFiles.length + ' test file(s)',
      details: { testFiles }
    });
  }

  return tasks;
}

/**
 * Generates Markdown and JSON run summary reports in reports/.
 * @param {string} targetRepo
 * @param {object} summaryData
 * @returns {string} Path to markdown report.
 */
function generateRunReport(targetRepo, summaryData) {
  const reportsDir = resolve(process.cwd(), 'reports');
  mkdirSync(reportsDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonPath = join(reportsDir, 'run-report-' + timestamp + '.json');
  const mdPath = join(reportsDir, 'run-report-' + timestamp + '.md');

  writeFileSync(jsonPath, JSON.stringify(summaryData, null, 2), 'utf8');

  const markdownContent = '# NightWatch Run Report\n' +
    '- **Timestamp**: ' + new Date().toISOString() + '\n' +
    '- **Target Repository**: ' + targetRepo + '\n' +
    '- **Status**: ' + summaryData.status + '\n' +
    '- **Tasks Discovered**: ' + summaryData.tasksDiscovered + '\n' +
    '- **Tasks Executed**: ' + summaryData.tasksExecuted + '\n' +
    '- **Git Integration**: ' + JSON.stringify(summaryData.gitCheck) + '\n\n' +
    '## Execution Details\n```json\n' + JSON.stringify(summaryData, null, 2) + '\n```\n';

  writeFileSync(mdPath, markdownContent, 'utf8');
  return mdPath;
}

/**
 * Performs a single autonomous maintenance cycle against the target repository (Tier 2).
 * @param {string} stateDir
 * @param {string} targetRepo
 * @returns {Promise<object>} Cycle execution summary.
 */
export async function runWorkerCycle(stateDir, targetRepo) {
  appendWal(stateDir, 'CYCLE_START', { targetRepo, timestamp: new Date().toISOString() });

  const testFiles = findTestFiles(targetRepo);
  let sealResult = null;
  if (testFiles.length > 0) {
    sealResult = computeTestSeal(testFiles);
    appendWal(stateDir, 'TEST_SEAL_VERIFIED', { fileCount: testFiles.length, seal: sealResult.seal });
  }

  const tasks = await discoverRealTasks(targetRepo);
  appendWal(stateDir, 'TASKS_DISCOVERED', { count: tasks.length, tasks: tasks.map(t => t.taskType) });

  let executionResults = [];
  let publishedPrs = [];
  
  for (const task of tasks) {
    const branchName = `nightwatch/fix-${task.taskType.toLowerCase()}-${Date.now()}`;
    if (isBranchOrPROpen(targetRepo, branchName)) {
      appendWal(stateDir, 'PR_DEDUPLICATED', { taskType: task.taskType, branchName });
      executionResults.push({ task, result: { success: true, status: 'ALREADY_EXISTS', branchName } });
      continue;
    }

    appendWal(stateDir, 'TIRION_TASK_START', { taskType: task.taskType, description: task.description });
    const result = await runTirionTaskInWorktree({
      repoPath: targetRepo,
      taskDescription: task.description,
      issue: task.taskType === 'SONAR_ISSUE' ? task.details : null
    });
    appendWal(stateDir, 'TIRION_TASK_COMPLETE', { taskType: task.taskType, result });

    let publishResult = null;
    if (result.success) {
      publishResult = await publishPullRequest({
        repoPath: targetRepo,
        taskId: `${task.taskType.toLowerCase()}-${Date.now()}`,
        branchName,
        commitMessage: `fix(nightwatch): automated resolution for ${task.description}`,
        rootCause: task.description
      });
      if (publishResult.success) {
        publishedPrs.push(publishResult);
      }
    }

    executionResults.push({ task, result, publishResult });
  }

  const gitCheck = existsSync(join(targetRepo, '.git'))
    ? testNightlyIntegration(targetRepo)
    : { canMerge: true, skipped: true, message: 'Non-git workspace target' };

  const cycleSummary = {
    status: 'SUCCESS',
    targetRepo,
    testFilesScanned: testFiles.length,
    tasksDiscovered: tasks.length,
    tasksExecuted: executionResults.length,
    publishedPrsCount: publishedPrs.length,
    publishedPrs,
    executionResults,
    gitCheck,
    completedAt: new Date().toISOString()
  };

  const reportPath = generateRunReport(targetRepo, cycleSummary);
  appendWal(stateDir, 'CYCLE_COMPLETE', { targetRepo, reportPath, cycleSummary });

  const checkpoint = {
    status: 'HEALTHY',
    targetRepo,
    lastCycleCompletedAt: new Date().toISOString(),
    testSeal: sealResult?.seal ?? null,
    reportPath
  };
  writeCheckpoint(stateDir, checkpoint);

  return cycleSummary;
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
export async function main() {
  const stateDir = DEFAULT_STATE_DIR;
  acquireLock(stateDir);

  const ledger = verifyLedger(stateDir);
  if (!ledger.valid) {
    appendWal(stateDir, 'LEDGER_TAMPER_DETECTED', { error: ledger.error });
    console.error('Ledger verification failed: ' + ledger.error);
    releaseLock(stateDir);
    process.exit(1);
  }

  const monitor = startHealthMonitor({ stateDir });
  registerCleanupHandlers(stateDir, monitor);

  const targetPathRaw = process.env.TARGET_REPO_PATH || './sample-workspace';
  const targetRepo = assertSafePath(process.cwd(), targetPathRaw);

  await runWorkerCycle(stateDir, targetRepo);

  const isOnce = process.argv.includes('--once');
  if (isOnce) {
    monitor.stop();
    releaseLock(stateDir);
    console.log('NightWatch Tier 2 worker cycle completed successfully.');
    process.exit(0);
  }

  const interval = setInterval(async () => {
    try {
      await runWorkerCycle(stateDir, targetRepo);
    } catch (err) {
      appendWal(stateDir, 'CYCLE_ERROR', { error: err.message });
      console.error('Cycle error:', err.message);
    }
  }, 30_000);

  if (interval.unref) {
    interval.unref();
  }
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  main().catch(err => {
    console.error('Worker fatal error:', err);
    process.exit(1);
  });
}
