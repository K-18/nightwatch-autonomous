import { runSafeBin } from './safe-exec.js';
﻿import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function runPreflightChecks({
  targetDir = process.cwd(),
  minNodeMajor = 20,
  requireGit = false,
  remainingQuotaRatio = 1,
  reserveFloorRatio = 0.2
} = {}) {
  const absTarget = resolve(targetDir);
  const checks = [];
  let ok = true;

  // 1. Node version check
  const nodeMajor = Number(process.versions.node.split('.')[0] || 0);
  const nodeOk = nodeMajor >= minNodeMajor;
  checks.push({
    name: 'node_version',
    ok: nodeOk,
    detail: `v${process.versions.node} (min required: >=${minNodeMajor})`
  });
  if (!nodeOk) ok = false;

  // 2. Target directory exists
  const dirOk = existsSync(absTarget);
  checks.push({
    name: 'target_dir',
    ok: dirOk,
    detail: dirOk ? absTarget : `Missing target directory: ${absTarget}`
  });
  if (!dirOk) ok = false;

  // 3. Git availability check
  let gitOk = false;
  let gitDetail = 'git not detected';
  try {
    const out = runSafeBin('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: absTarget,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    gitOk = out === 'true';
    gitDetail = gitOk ? 'inside git work tree' : 'not a git work tree';
  } catch {
    gitOk = false;
    gitDetail = 'not a git repository or git unavailable';
  }
  checks.push({ name: 'git_repo', ok: requireGit ? gitOk : true, detail: gitDetail });
  if (requireGit && !gitOk) ok = false;

  // 4. Quota headroom check
  const quotaOk = Number(remainingQuotaRatio) > Number(reserveFloorRatio);
  checks.push({
    name: 'quota_headroom',
    ok: quotaOk,
    detail: `remaining=${Math.round(Number(remainingQuotaRatio) * 100)}% (floor=${Math.round(Number(reserveFloorRatio) * 100)}%)`
  });
  if (!quotaOk) ok = false;

  return { ok, checks, checkedAt: new Date().toISOString() };
}

export function writeLiveHeartbeat(stateDir, {
  shiftId,
  phase = 'RUNNING',
  currentTask = '—',
  completed = 0,
  skipped = 0,
  remainingQuotaRatio = 1,
  note = ''
} = {}) {
  mkdirSync(stateDir, { recursive: true });
  const statusPath = join(stateDir, 'STATUS.md');
  const lines = [
    `# NightWatch Live Heartbeat`,
    '',
    `- **Shift ID:** \`${shiftId}\``,
    `- **Phase:** \`${phase}\``,
    `- **Updated:** ${new Date().toISOString()}`,
    `- **Current Task:** \`${currentTask}\``,
    `- **Completed / Skipped:** ${completed} / ${skipped}`,
    `- **Quota Headroom:** ${Math.round(Number(remainingQuotaRatio) * 100)}%`,
    ...(note ? [`- **Note:** ${note}`] : []),
    ''
  ];
  writeFileSync(statusPath, lines.join('\n'), 'utf8');
  return statusPath;
}
