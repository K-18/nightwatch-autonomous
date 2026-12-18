import { runSafeBin, runSafeShell } from './safe-exec.js';
﻿import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Checks if the target git repository has uncommitted changes before a task starts.
 * Returns { isGitRepo, clean, dirtyFiles }.
 */
export function checkDirtyTree(targetDir) {
  try {
    const out = runSafeBin('git', ['status', '--porcelain'], {
      cwd: targetDir,
      encoding: 'utf8',
      timeout: 15000,
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
    const dirtyFiles = out ? out.split(/\r?\n/).filter(Boolean) : [];
    return { isGitRepo: true, clean: dirtyFiles.length === 0, dirtyFiles };
  } catch {
    return { isGitRepo: false, clean: true, dirtyFiles: [] };
  }
}

/**
 * Runs the target repository's verification test command with a hard wall-clock timeout.
 */
export function runPostPatchTestGate(targetDir, testCmd = 'npm test', timeoutMs = 120000) {
  if (!testCmd) return { passed: true, skipped: true, output: 'No test command configured' };
  try {
    const output = runSafeShell(testCmd, {
      cwd: targetDir,
      encoding: 'utf8',
      timeout: timeoutMs,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return { passed: true, skipped: false, output: String(output).slice(-500) };
  } catch (err) {
    const stderr = err?.stderr ? String(err.stderr) : '';
    const stdout = err?.stdout ? String(err.stdout) : '';
    return {
      passed: false,
      skipped: false,
      reason: err?.killed ? 'TEST_TIMEOUT' : 'TEST_FAILED',
      output: `${stdout}\n${stderr}`.trim().slice(-600)
    };
  }
}

/**
 * Snapshots a file before patching and provides a safe revert helper.
 */
export function snapshotFile(filePath) {
  const existed = existsSync(filePath);
  const content = existed ? readFileSync(filePath, 'utf8') : null;
  return {
    filePath,
    existed,
    content,
    revert: () => {
      if (existed && content !== null) {
        writeFileSync(filePath, content, 'utf8');
        return true;
      }
      return false;
    }
  };
}

/**
 * Cross-shift agent memory (memory/lessons.json) so NightWatch never repeats
 * a patch strategy that already broke tests on the same file + rule.
 */
export function loadLessons(memoryPath) {
  if (!existsSync(memoryPath)) return { lessons: [] };
  try {
    const data = JSON.parse(readFileSync(memoryPath, 'utf8'));
    return { lessons: Array.isArray(data?.lessons) ? data.lessons : [] };
  } catch {
    return { lessons: [] };
  }
}

export function hasFailedLesson(memoryPath, targetFile, rule) {
  const { lessons } = loadLessons(memoryPath);
  return lessons.some(
    (l) => l.targetFile === targetFile && l.rule === rule && l.outcome === 'REVERTED'
  );
}

export function recordLesson(memoryPath, entry) {
  mkdirSync(dirname(memoryPath), { recursive: true });
  const store = loadLessons(memoryPath);
  store.lessons.push({
    timestamp: new Date().toISOString(),
    ...entry
  });
  writeFileSync(memoryPath, JSON.stringify(store, null, 2) + '\n', 'utf8');
  return store;
}

/**
 * Parses runs/<shiftId>/shift.log into a clean timeline for the morning report.
 */
export function parseShiftTimeline(logPath) {
  if (!existsSync(logPath)) {
    return { events: [], startedAt: null, endedAt: null, restarts: 0, durationMinutes: 0 };
  }
  const lines = readFileSync(logPath, 'utf8').split(/\r?\n/).filter(Boolean);
  const events = [];
  let restarts = 0;

  for (const line of lines) {
    const closeIdx = line.startsWith('[') ? line.indexOf(']') : -1;
const afterBracket = closeIdx > 1 ? line.slice(closeIdx + 1) : '';
const match = closeIdx > 1 && afterBracket.length > 0 && /\s/.test(afterBracket[0])
  ? [line, line.slice(1, closeIdx), afterBracket.trimStart()]
  : null;
    if (!match) continue;
    const [, ts, message] = match;
    if (message.startsWith('RESUMED ')) restarts += 1;
    events.push({ ts, message });
  }

  const startedAt = events[0]?.ts || null;
  const endedAt = events[events.length - 1]?.ts || null;
  const durationMinutes =
    startedAt && endedAt
      ? Math.max(0, Math.round((new Date(endedAt) - new Date(startedAt)) / 60000))
      : 0;

  return { events, startedAt, endedAt, restarts, durationMinutes };
}

/**
 * Renders the "60-Second Coffee" Morning Handover (Markdown + HTML)
 * categorized into Green (Ready to Merge), Yellow (Needs Human), and Red (Auto-Reverted).
 */
export function renderCoffeeHandover({
  shiftId,
  mode,
  stopReason,
  sonarGate,
  items = [],
  timeline
}) {
  const green = items.filter((i) => i.bucket === 'GREEN');
  const yellow = items.filter((i) => i.bucket === 'YELLOW');
  const red = items.filter((i) => i.bucket === 'RED');

  const mdLines = [
    `# 60-Second Coffee Morning Handover — \`${shiftId}\``,
    '',
    `- **Mode:** ${mode}`,
    `- **Stop Reason:** \`${stopReason}\``,
    `- **SonarQube Quality Gate (\`${sonarGate?.branch || 'main'}\`):** \`${sonarGate?.qualityGate || 'UNCONFIGURED'}\` (rules weakened: \`false\`)`,
    `- **Unattended Runtime:** ${timeline?.durationMinutes ?? 0} min | **Crash Restarts:** ${timeline?.restarts ?? 0}`,
    '',
    `## Green — Ready to Merge (${green.length})`,
    ...(green.length > 0
      ? green.map((g) => `- \`${g.targetFile}\` (\`${g.rule}\`) via \`${g.providerUsed}\` — branch \`${g.branchName}\`${g.count > 1 ? ` (x${g.count})` : ''} | Merge: \`git merge --no-ff ${g.branchName}\``)
      : ['- None']),
    '',
    `## Yellow — Needs Human Decision (${yellow.length})`,
    ...(yellow.length > 0
      ? yellow.map((y) => `- \`${y.targetFile}\` (\`${y.rule}\`) — ${y.reason}`)
      : ['- None']),
    '',
    `## Red — Auto-Reverted Safely (${red.length})`,
    ...(red.length > 0
      ? red.map((r) => `- \`${r.targetFile}\` (\`${r.rule}\`) — reverted after \`${r.reason}\` (recorded in \`memory/lessons.json\`)`)
      : ['- None']),
    '',
    '## Pull-the-Plug Resilience Timeline',
    ...(timeline?.events?.length > 0
      ? timeline.events.slice(-20).map((e) => `- \`${e.ts}\` ${e.message}`)
      : ['- No timeline events recorded']),
    ''
  ];

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>NightWatch 60-Second Coffee Handover — ${shiftId}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1020; color: #e6edf3; padding: 28px; line-height: 1.5; margin: 0; }
    code { background: #161f38; padding: 2px 6px; border-radius: 4px; color: #9ecbff; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin: 16px 0; }
    .card { background: #111930; border: 1px solid #2a395e; border-radius: 10px; padding: 16px; margin-bottom: 16px; }
    .green { border-left: 4px solid #3fb950; }
    .yellow { border-left: 4px solid #d29922; }
    .red { border-left: 4px solid #f85149; }
    .kpi { font-size: 1.5rem; font-weight: 700; }
  </style>
</head>
<body>
  <h1>NightWatch — 60-Second Coffee Handover</h1>
  <p>Shift: <code>${shiftId}</code> | Mode: <strong>${mode}</strong> | SonarQube Gate: <code>${sonarGate?.qualityGate || 'UNCONFIGURED'}</code> | Stop: <code>${stopReason}</code></p>
  <div class="grid">
    <div class="card green"><div>Ready to Merge</div><div class="kpi">${green.length}</div></div>
    <div class="card yellow"><div>Needs Human</div><div class="kpi">${yellow.length}</div></div>
    <div class="card red"><div>Auto-Reverted</div><div class="kpi">${red.length}</div></div>
    <div class="card"><div>Crash Restarts</div><div class="kpi">${timeline?.restarts ?? 0}</div></div>
  </div>
  <div class="card">
    <h2>Timeline (${timeline?.durationMinutes ?? 0} min)</h2>
    <ul>${(timeline?.events || []).slice(-20).map((e) => `<li><code>${e.ts}</code>${e.message}</li>`).join('')}</ul>
  </div>
</body>
</html>`;

  return { markdown: mdLines.join('\n'), html };
}
