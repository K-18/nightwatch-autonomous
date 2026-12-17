import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runTwoAgentNightShiftHandoff } from './agent-handoff.js';

export function parseHandoffArgs(argv = process.argv.slice(2)) {
  const opts = {
    targetDir: process.cwd(),
    runsDir: null,
    shiftId: null,
    resume: false,
    rule: 'javascript:S2871',
    targetFile: 'src/strings.js',
    stepDelayMs: 0,
    json: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--resume') opts.resume = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--target' && argv[i + 1]) opts.targetDir = argv[++i];
    else if (arg === '--runs-dir' && argv[i + 1]) opts.runsDir = argv[++i];
    else if (arg === '--shift-id' && argv[i + 1]) opts.shiftId = argv[++i];
    else if (arg === '--rule' && argv[i + 1]) opts.rule = argv[++i];
    else if (arg === '--file' && argv[i + 1]) opts.targetFile = argv[++i];
    else if (arg === '--step-delay-ms' && argv[i + 1]) opts.stepDelayMs = Number(argv[++i]) || 0;
  }

  opts.targetDir = resolve(opts.targetDir);
  opts.runsDir = opts.runsDir ? resolve(opts.runsDir) : join(opts.targetDir, 'runs');
  return opts;
}

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export async function runNightShiftCli(argv = process.argv.slice(2)) {
  const opts = parseHandoffArgs(argv);

  const result = await runTwoAgentNightShiftHandoff({
    runsDir: opts.runsDir,
    shiftId: opts.shiftId || undefined,
    autoResume: opts.resume,
    issue: {
      rule: opts.rule,
      targetFile: opts.targetFile,
      severity: 'HIGH',
      message: `Overnight check on ${opts.targetFile} (${opts.rule})`
    },
    omegaTriageFn: async (issue) => {
      await sleep(opts.stepDelayMs);
      return {
        agent: 'omega-triage',
        rule: issue.rule,
        targetFile: issue.targetFile,
        severity: issue.severity,
        summary: issue.message,
        handoffTo: 'tirion-patch'
      };
    },
    tirionPatchFn: async (triageBrief) => {
      await sleep(opts.stepDelayMs);
      return {
        agent: 'tirion-patch',
        applied: true,
        targetFile: triageBrief.targetFile,
        rule: triageBrief.rule,
        branchName: `nightwatch/fix-${String(triageBrief.rule || 'issue').replace(/[^a-zA-Z0-9_-]/g, '-')}`,
        note: `Patched ${triageBrief.targetFile} per Omega triage brief.`
      };
    },
    sonarGateFn: async () => {
      await sleep(opts.stepDelayMs);
      return {
        agent: 'sonarqube-gate',
        branch: 'main',
        qualityGate: 'OK',
        rulesWeakened: false
      };
    }
  });

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Shift: ${result.shiftId} | Status: ${result.status} | Resumed: ${result.resumed} (restarts: ${result.restartsCount})`);
    console.log(`Steps executed this run: ${result.executedThisRun.join(', ') || 'none'}`);
    console.log(`Log: ${result.logPath}`);
    console.log(`Checkpoint: ${result.checkpointPath}`);
  }

  return result;
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runNightShiftCli().catch((err) => {
    console.error('NightShift CLI failed:', err);
    process.exit(1);
  });
}
