import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseNightWatchCliArgs } from './cli.js';
import { computeHotspotRadar } from './hotspot-radar.js';
import { runCompetitionShift } from './competition-runner.js';
import { runSixHourEnduranceLoop, SIX_HOUR_MS } from './six-hour-guard.js';

export function renderUnifiedHtmlReport({
  shiftId,
  dryRun,
  targetDir,
  hotspots = [],
  enduranceResult,
  taskReports = []
}) {
  const hotspotRows = hotspots.length > 0
    ? hotspots
        .map(
          (h) =>
            `<tr><td><code>${h.file}</code></td><td>${h.fragilityScore}/100</td><td>${h.fanIn}</td><td>${h.churn}</td><td>${(h.reasons || []).join(', ') || '—'}</td></tr>`
        )
        .join('')
    : '<tr><td colspan="5">No source hotspots detected.</td></tr>';

  const taskRows = taskReports.length > 0
    ? taskReports
        .map(
          (r) =>
            `<tr><td><code>${r.branchName}</code></td><td>${r.status}</td><td><code>${r.riskVerdict}</code></td><td><code>${r.headSha}</code></td><td><code>${(r.manifest?.digest || '').slice(0, 16)}…</code></td></tr>`
        )
        .join('')
    : '<tr><td colspan="5">No tasks executed.</td></tr>';

  const digest = enduranceResult?.manifest?.digest || '—';
  const stopReason = enduranceResult?.stopReason || 'COMPLETED_QUEUE';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>NightWatch Unified Report — ${shiftId}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1020; color: #e6edf3; padding: 28px; line-height: 1.5; margin: 0; }
    h1, h2 { margin-top: 0; }
    code { background: #161f38; padding: 2px 6px; border-radius: 4px; color: #9ecbff; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .card { background: #111930; border: 1px solid #2a395e; border-radius: 10px; padding: 16px; margin-bottom: 16px; }
    .kpi { font-size: 1.5rem; font-weight: 700; color: #7ee787; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #23304f; font-size: 0.92rem; }
    th { color: #8b949e; font-weight: 600; }
  </style>
</head>
<body>
  <h1>NightWatch Unified Shift Report</h1>
  <p>Shift ID: <code>${shiftId}</code> | Mode: <strong>${dryRun ? 'Dry-Run / Demo' : 'Live'}</strong> | Target: <code>${targetDir}</code></p>

  <div class="grid">
    <div class="card"><div>Completed Tasks</div><div class="kpi">${enduranceResult?.completedCount ?? 0}</div></div>
    <div class="card"><div>Skipped / Paused</div><div class="kpi">${enduranceResult?.skippedCount ?? 0}</div></div>
    <div class="card"><div>Stop Reason</div><div><code>${stopReason}</code></div></div>
    <div class="card"><div>Run Manifest Digest</div><div><code>${digest.slice(0, 20)}…</code></div></div>
  </div>

  <div class="card">
    <h2>Pre-Bug Hot-Spot Radar</h2>
    <table>
      <thead><tr><th>File</th><th>Fragility</th><th>Fan-In</th><th>Churn</th><th>Factors</th></tr></thead>
      <tbody>${hotspotRows}</tbody>
    </table>
  </div>

  <div class="card">
    <h2>Executed Tasks &amp; Provenance</h2>
    <table>
      <thead><tr><th>Branch</th><th>Status</th><th>Risk Verdict</th><th>Base SHA</th><th>Task Digest</th></tr></thead>
      <tbody>${taskRows}</tbody>
    </table>
  </div>
</body>
</html>`;
}

export async function runUnifiedNightWatchCli(argv = process.argv.slice(2)) {
  const parsed = parseNightWatchCliArgs(argv);
  if (parsed.help) {
    console.log('Usage: node src/run-nightwatch.js [--dry-run] [--target <dir>] [--max-tasks <n>] [--json]');
    return { help: true };
  }

  const targetDir = resolve(parsed.target || process.cwd());
  const dryRun = argv.includes('--dry-run') || parsed.dryRun;
  const reportDir = join(targetDir, 'reports');
  const stateDir = join(targetDir, 'state', 'six-hour');
  mkdirSync(reportDir, { recursive: true });
  mkdirSync(stateDir, { recursive: true });

  const shiftId = `nw-unified-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const hotspots = computeHotspotRadar(targetDir, { limit: parsed.maxTasks });

  const tasks = (hotspots.length > 0 ? hotspots : [{ file: 'src/strings.js', fragilityScore: 0 }])
    .slice(0, parsed.maxTasks)
    .map((h, idx) => ({
      id: `task-${idx + 1}`,
      targetFile: h.file,
      fragilityScore: h.fragilityScore
    }));

  const taskReports = [];
  const enduranceResult = await runSixHourEnduranceLoop({
    tasks,
    stateDir,
    durationMs: SIX_HOUR_MS,
    remainingQuotaRatio: dryRun ? 1 : 0.85,
    sleepFn: async () => {},
    runTaskFn: async (task) => {
      const comp = await runCompetitionShift({
        rootDir: targetDir,
        workspaceDir: targetDir,
        reportDir,
        targetFile: task.targetFile,
        issue: {
          component: task.targetFile,
          rule: 'nightwatch:hotspot-check',
          message: `Stewardship check (fragility ${task.fragilityScore}/100)`
        },
        dryRun
      });
      taskReports.push(comp);
      return comp;
    }
  });

  const htmlPath = join(reportDir, 'morning-report.html');
  const mdPath = join(reportDir, 'UNIFIED_SHIFT_REPORT.md');

  writeFileSync(
    htmlPath,
    renderUnifiedHtmlReport({
      shiftId,
      dryRun,
      targetDir,
      hotspots,
      enduranceResult,
      taskReports
    }),
    'utf8'
  );

  writeFileSync(
    mdPath,
    [
      `# NightWatch Unified Shift Report — \`${shiftId}\``,
      '',
      `- **Mode:** ${dryRun ? 'Dry-Run / Demo' : 'Live'}`,
      `- **Target:** \`${targetDir}\``,
      `- **Completed / Skipped:** ${enduranceResult.completedCount} / ${enduranceResult.skippedCount}`,
      `- **Stop Reason:** \`${enduranceResult.stopReason}\``,
      `- **Checkpoint File:** \`${enduranceResult.checkpointPath}\``,
      `- **Manifest SHA-256 Digest:** \`${enduranceResult.manifest.digest}\``,
      '',
      '## Top Hot-Spots',
      ...(hotspots.length > 0
        ? hotspots.map((h) => `- \`${h.file}\` — fragility ${h.fragilityScore}/100 (fanIn=${h.fanIn}, churn=${h.churn})`)
        : ['- None detected'])
    ].join('\n'),
    'utf8'
  );

  const summary = {
    shiftId,
    dryRun,
    targetDir,
    completedCount: enduranceResult.completedCount,
    skippedCount: enduranceResult.skippedCount,
    stopReason: enduranceResult.stopReason,
    checkpointPath: enduranceResult.checkpointPath,
    htmlPath,
    mdPath,
    manifestDigest: enduranceResult.manifest.digest
  };

  if (parsed.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`NightWatch shift complete: ${summary.completedCount} completed, ${summary.skippedCount} skipped`);
    console.log(`HTML report: ${summary.htmlPath}`);
    console.log(`Markdown report: ${summary.mdPath}`);
    console.log(`Manifest digest: ${summary.manifestDigest}`);
  }

  return summary;
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runUnifiedNightWatchCli().catch((err) => {
    console.error('NightWatch CLI failed:', err);
    process.exit(1);
  });
}
