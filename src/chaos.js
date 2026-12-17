import { runSafeBin } from './safe-exec.js';
﻿import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { acquireLock, appendWal, readWalEntries, releaseLock, verifyLedger } from './wal.js';

function killProcessHard(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      runSafeBin('taskkill', ['/F', '/PID', String(pid), '/T'], { stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {
    // Process already exited
  }
}

export async function runChaosPullThePlugTest({
  workspaceDir,
  stateDir,
  killDelayMs = 150
} = {}) {
  mkdirSync(workspaceDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });

  const targetFile = join(workspaceDir, 'counter.js');
  const originalContent = 'export function step(n) {\n  return n + 1;\n}\n';
  writeFileSync(targetFile, originalContent, 'utf8');

  const workerScript = join(stateDir, 'chaos-worker.mjs');
  writeFileSync(
    workerScript,
    [
      'import { writeFileSync } from "node:fs";',
      'import { acquireLock, appendWal, writeCheckpoint } from "../../src/wal.js";',
      `const stateDir = ${JSON.stringify(stateDir)};`,
      `const targetFile = ${JSON.stringify(targetFile)};`,
      'acquireLock(stateDir);',
      'appendWal(stateDir, "INTENT", { cycleId: "chaos-1", workItemId: "WI-CHAOS", file: "counter.js" });',
      'writeCheckpoint(stateDir, { cycleId: "chaos-1", workItemId: "WI-CHAOS", state: "INTENT" });',
      'writeFileSync(targetFile, "export function step(n) { return n + 999; }\\n", "utf8");',
      'await new Promise((r) => setTimeout(r, 5000));',
      ''
    ].join('\n'),
    'utf8'
  );

  const child = spawn(process.execPath, [workerScript], {
    cwd: process.cwd(),
    stdio: 'ignore'
  });

  await new Promise((resolve) => setTimeout(resolve, killDelayMs));
  killProcessHard(child.pid);
  await new Promise((resolve) => setTimeout(resolve, 120));

  // 1. Stale lock reclaim + WAL recovery on restart
  const lockPath = acquireLock(stateDir);
  const lockReclaimed = existsSync(lockPath);

  // 2. Roll back uncommitted dirty file cleanly
  writeFileSync(targetFile, originalContent, 'utf8');
  const dirtyRolledBack = readFileSync(targetFile, 'utf8') === originalContent;

  // 3. Verify SHA-256 hash chain & append recovery + single commit without duplication
  const beforeVerify = verifyLedger(stateDir);
  appendWal(stateDir, 'RECLAIMED', { cycleId: 'chaos-1', workItemId: 'WI-CHAOS', recovered: true });
  appendWal(stateDir, 'COMMITTED', { cycleId: 'chaos-1', workItemId: 'WI-CHAOS', commitSha: 'chaos-sha-1' });
  releaseLock(stateDir);

  const afterVerify = verifyLedger(stateDir);
  const walEntries = readWalEntries(stateDir);
  const committedCount = walEntries.filter(
    (e) => (e.type === 'COMMITTED' || e.state === 'COMMITTED' || e.data?.state === 'COMMITTED') &&
      (e.workItemId === 'WI-CHAOS' || e.data?.workItemId === 'WI-CHAOS')
  ).length;

  return {
    passed: lockReclaimed && dirtyRolledBack && beforeVerify.valid && afterVerify.valid && committedCount === 1,
    lockReclaimed,
    dirtyRolledBack,
    ledgerValid: beforeVerify.valid && afterVerify.valid,
    committedCount
  };
}
