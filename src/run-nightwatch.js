import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseNightWatchCliArgs } from './cli.js';
import { computeHotspotRadar } from './hotspot-radar.js';
import { runCompetitionShift } from './competition-runner.js';
import { runSixHourEnduranceLoop, SIX_HOUR_MS } from './six-hour-guard.js';
import { runPreflightChecks, writeLiveHeartbeat } from './preflight.js';
import { executeWithProviderFallback } from './provider-fallback.js';
import { renderEnhancedMorningSection } from './report-enhancer.js';
import { acquireShiftLock, applyPatchWithRollback, sha256Text } from './security-invariants.js';

export function renderUnifiedHtmlReport({
  shiftId,
  dryRun,
  targetDir,
  preflight,
  hotspots = [],
  enduranceResult,
  taskReports = [],
  enhancedSections = []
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
            `<tr><td><code>${r.branchName}</code></td><td>${r.status}</td><td><code>${r.riskVerdict}</code></td><td><code>${r.providerUsed || 'primary_llm'}</code></td><td><code>${(r.manifest?.digest || '').slice(0, 16)}…</code></td></tr>`
        )
        .join('')
    : '<tr><td colspan="5">No tasks executed.</td></tr>';

  const digest = enduranceResult?.manifest?.digest || '—';
  const stopReason = enduranceResult?.stopReason || 'COMPLETED_QUEUE';
  const preflightBadge = preflight?.ok ? 'PASS' : 'DEGRADED';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>NightWatch Unified Report — ${shiftId}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1020; color: #e6edf3; padding: 28px; line-height: 1.5; margin: 0; }
    h1, h2, h3 { margin-top: 0; }
    code { background: #161f38; padding: 2px 6px; border-radius: 4px; color: #9ecbff; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .card { background: #111930; border: 1px solid #2a395e; border-radius: 10px; padding: 16px; margin-bottom: 16px; }
    .kpi { font-size: 1.5rem; font-weight: 700; color: #7ee787; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #23304f; font-size: 0.92rem; }
    th { color: #8b949e; font-weight: 600; }
    td.del { background: rgba(248, 81, 73, 0.16); }
    td.add { background: rgba(46, 160, 67, 0.18); }
  </style>
</head>
<body>
  <h1>NightWatch Unified Shift Report</h1>
  <p>Shift ID: <code>${shiftId}</code> | Mode: <strong>${dryRun ? 'Dry-Run / Demo' : 'Live'}</strong> | Pre-Flight: <code>${preflightBadge}</code> | Target: <code>${targetDir}</code></p>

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
      <thead><tr><th>Branch</th><th>Status</th><th>Risk Verdict</th><th>Provider Used</th><th>Task Digest</th></tr></thead>
      <tbody>${taskRows}</tbody>
    </table>
  </div>

  ${enhancedSections.join('\n')}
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
  const lock = acquireShiftLock(stateDir, shiftId);
  if (!lock.acquired) {
    throw new Error(`Another NightWatch shift holds lock in ${stateDir} (${lock.holder})`);
  }

  try {
    const remainingQuotaRatio = dryRun ? 1 : 0.85;
    const preflight = runPreflightChecks({
      targetDir,
      remainingQuotaRatio,
      requireGit: false
    });

    const statusPath = writeLiveHeartbeat(stateDir, {
      shiftId,
      phase: 'PREFLIGHT_DONE',
      currentTask: 'initializing',
      completed: 0,
      skipped: 0,
      remainingQuotaRatio,
      note: preflight.ok ? 'All pre-flight checks passed' : 'Pre-flight degraded; continuing in safe mode'
    });

    const hotspots = computeHotspotRadar(targetDir, { limit: parsed.maxTasks });
    const tasks = (hotspots.length > 0 ? hotspots : [{ file: 'src/strings.js', fragilityScore: 0 }])
      .slice(0, parsed.maxTasks)
      .map((h, idx) => ({
        id: `task-${idx + 1}`,
        targetFile: h.file,
        fragilityScore: h.fragilityScore
      }));

    const taskReports = [];
    const enhancedSections = [];
    let skippedTasks = 0;

    const enduranceResult = await runSixHourEnduranceLoop({
      tasks,
      stateDir,
      durationMs: SIX_HOUR_MS,
      remainingQuotaRatio,
      sleepFn: async () => {},
      runTaskFn: async (task) => {
        const candidatePath = join(targetDir, task.targetFile);
        const initialContent = existsSync(candidatePath) ? readFileSync(candidatePath, 'utf8') : '';

        const wrapped = await executeWithProviderFallback(task, {
          primaryFn: async () => {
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
            return comp;
          },
          deterministicFn: async () => {
            const patchOutcome = !dryRun && existsSync(candidatePath)
              ? applyPatchWithRollback(candidatePath)
              : { ok: true, beforeText: initialContent, afterText: initialContent };
            const digest = sha256Text(`${task.id}:${task.targetFile}:${patchOutcome.afterText}`);
            return {
              branchName: `nightwatch/fallback-${task.id}`,
              status: patchOutcome.ok ? 'VERIFIED_FALLBACK' : 'ROLLED_BACK',
              riskVerdict: patchOutcome.ok ? 'SAFE_READY' : 'HUMAN_REVIEW',
              headSha: 'HEAD',
              beforeText: patchOutcome.beforeText ?? initialContent,
              afterText: patchOutcome.afterText ?? initialContent,
              manifest: { digest }
            };
          }
        });

        if (wrapped.degraded) {
          skippedTasks += 1;
        }

        const comp = {
          ...wrapped.result,
          providerUsed: wrapped.providerUsed
        };
        taskReports.push(comp);

        const currentDiskContent = existsSync(candidatePath) ? readFileSync(candidatePath, 'utf8') : initialContent;
        enhancedSections.push(
          renderEnhancedMorningSection({
            branchName: comp.branchName || `nightwatch/${task.id}`,
            baseSha: comp.headSha || 'HEAD',
            targetFile: task.targetFile,
            beforeText: comp.beforeText ?? initialContent,
            afterText: comp.afterText ?? currentDiskContent,
            trigger: 'nightwatch:hotspot-check',
            memoryLesson: `Fragility score ${task.fragilityScore}/100`,
            providerUsed: wrapped.providerUsed,
            verdict: comp.riskVerdict || 'SAFE_READY'
          })
        );

        writeLiveHeartbeat(stateDir, {
          shiftId,
          phase: 'RUNNING',
          currentTask: task.targetFile,
          completed: taskReports.length,
          skipped: skippedTasks,
          remainingQuotaRatio
        });

        return comp;
      }
    });

    writeLiveHeartbeat(stateDir, {
      shiftId,
      phase: 'COMPLETED',
      currentTask: '—',
      completed: enduranceResult.completedCount,
      skipped: skippedTasks,
      remainingQuotaRatio,
      note: `Stop reason: ${enduranceResult.stopReason}`
    });

    const htmlPath = join(reportDir, 'morning-report.html');
    const mdPath = join(reportDir, 'UNIFIED_SHIFT_REPORT.md');

    writeFileSync(
      htmlPath,
      renderUnifiedHtmlReport({
        shiftId,
        dryRun,
        targetDir,
        preflight,
        hotspots,
        enduranceResult,
        taskReports,
        enhancedSections
      }),
      'utf8'
    );

    writeFileSync(
      mdPath,
      [
        `# NightWatch Unified Shift Report — \`${shiftId}\``,
        '',
        `- **Mode:** ${dryRun ? 'Dry-Run / Demo' : 'Live'}`,
        `- **Pre-Flight OK:** ${preflight.ok}`,
        `- **Target:** \`${targetDir}\``,
        `- **Heartbeat File:** \`${statusPath}\``,
        `- **Completed / Skipped:** ${enduranceResult.completedCount} / ${skippedTasks}`,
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
      preflightOk: preflight.ok,
      targetDir,
      statusPath,
      completedCount: enduranceResult.completedCount,
      skippedCount: skippedTasks,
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
      console.log(`Heartbeat: ${summary.statusPath}`);
      console.log(`HTML report: ${summary.htmlPath}`);
      console.log(`Markdown report: ${summary.mdPath}`);
      console.log(`Manifest digest: ${summary.manifestDigest}`);
    }

    return summary;
  } finally {
    lock.release();
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runUnifiedNightWatchCli().catch((err) => {
    console.error('NightWatch CLI failed:', err);
    process.exit(1);
  });
}
