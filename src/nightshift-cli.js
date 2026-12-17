import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runTwoAgentNightShiftHandoff } from './agent-handoff.js';
import { executeWithProviderFallback } from './provider-fallback.js';
import { applyPatchWithRollback } from './loophole-hardening.js';

export function parseHandoffArgs(argv = process.argv.slice(2)) {
  const opts = {
    targetDir: process.cwd(),
    runsDir: null,
    shiftId: null,
    resume: false,
    dryRun: false,
    rule: 'javascript:S2871',
    targetFile: 'src/strings.js',
    stepDelayMs: 0,
    json: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--resume') opts.resume = true;
    else if (arg === '--dry-run') opts.dryRun = true;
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

async function fetchLiveSonarIssue({ hostUrl, projectKey, token, fallbackIssue }) {
  if (!projectKey) return { source: 'local_fallback', issue: fallbackIssue };
  const url = `${hostUrl.replace(/\/$/, '')}/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&resolved=false&ps=1`;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) return { source: `sonar_http_${res.status}`, issue: fallbackIssue };
    const data = await res.json();
    const top = data?.issues?.[0];
    if (!top) return { source: 'sonar_clean', issue: fallbackIssue };
    const filePart = String(top.component || '').split(':').pop() || fallbackIssue.targetFile;
    return {
      source: 'sonarqube_live',
      issue: {
        rule: top.rule || fallbackIssue.rule,
        targetFile: filePart,
        severity: top.severity || 'MAJOR',
        message: top.message || fallbackIssue.message
      }
    };
  } catch (err) {
    return { source: `sonar_error:${err?.message || 'fetch_failed'}`, issue: fallbackIssue };
  }
}

async function fetchLiveSonarGate({ hostUrl, projectKey, token, branch = 'main' }) {
  if (!projectKey || !token) {
    return {
      agent: 'sonarqube-gate',
      branch,
      qualityGate: 'UNCONFIGURED',
      rulesWeakened: false,
      note: 'Set SONAR_PROJECT_KEY and SONAR_TOKEN for live SonarQube quality gate verification.'
    };
  }
  const url = `${hostUrl.replace(/\/$/, '')}/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}&branch=${encodeURIComponent(branch)}`;
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      return { agent: 'sonarqube-gate', branch, qualityGate: 'ERROR', rulesWeakened: false, httpStatus: res.status };
    }
    const data = await res.json();
    const status = data?.projectStatus?.status || 'ERROR';
    return {
      agent: 'sonarqube-gate',
      branch,
      qualityGate: status,
      rulesWeakened: false,
      source: 'sonarqube_live'
    };
  } catch (err) {
    return {
      agent: 'sonarqube-gate',
      branch,
      qualityGate: 'ERROR',
      rulesWeakened: false,
      error: err?.message || String(err)
    };
  }
}

export async function runNightShiftCli(argv = process.argv.slice(2), env = process.env) {
  const opts = parseHandoffArgs(argv);
  const sonarHost = env.SONAR_HOST_URL || 'https://sonarcloud.io';
  const sonarProject = env.SONAR_PROJECT_KEY || '';
  const sonarToken = env.SONAR_TOKEN || '';

  const fallbackIssue = {
    rule: opts.rule,
    targetFile: opts.targetFile,
    severity: 'HIGH',
    message: `Overnight check on ${opts.targetFile} (${opts.rule})`
  };

  const result = await runTwoAgentNightShiftHandoff({
    runsDir: opts.runsDir,
    shiftId: opts.shiftId || undefined,
    autoResume: opts.resume,
    issue: fallbackIssue,
    omegaTriageFn: async (issue) => {
      await sleep(opts.stepDelayMs);
      if (opts.dryRun) {
        return {
          agent: 'omega-triage',
          mode: 'dry-run',
          rule: issue.rule,
          targetFile: issue.targetFile,
          severity: issue.severity,
          summary: issue.message,
          handoffTo: 'tirion-patch'
        };
      }
      const live = await fetchLiveSonarIssue({
        hostUrl: sonarHost,
        projectKey: sonarProject,
        token: sonarToken,
        fallbackIssue: issue
      });
      return {
        agent: 'omega-triage',
        mode: 'live',
        source: live.source,
        rule: live.issue.rule,
        targetFile: live.issue.targetFile,
        severity: live.issue.severity,
        summary: live.issue.message,
        handoffTo: 'tirion-patch'
      };
    },
    tirionPatchFn: async (triageBrief) => {
      await sleep(opts.stepDelayMs);
      const branchName = `nightwatch/fix-${String(triageBrief.rule || 'issue').replace(/[^a-zA-Z0-9_-]/g, '-')}`;
      if (opts.dryRun) {
        return {
          agent: 'tirion-patch',
          mode: 'dry-run',
          applied: true,
          targetFile: triageBrief.targetFile,
          rule: triageBrief.rule,
          branchName,
          note: `Dry-run patch simulated for ${triageBrief.targetFile}.`
        };
      }

      const targetPath = join(opts.targetDir, triageBrief.targetFile || opts.targetFile);
      const wrapped = await executeWithProviderFallback(triageBrief, {
        primaryFn: async () => {
          const prompt = `Fix ${triageBrief.rule} in ${triageBrief.targetFile}: ${triageBrief.summary}`;
          const stdout = execFileSync('tirion', ['--prompt', prompt], {
            cwd: opts.targetDir,
            encoding: 'utf8',
            timeout: 120000,
            stdio: ['ignore', 'pipe', 'pipe']
          });
          return { ok: true, applied: true, output: stdout.slice(0, 400) };
        },
        deterministicFn: async () => {
          const res = applyPatchWithRollback(targetPath);
          return { ok: true, applied: res.ok, rolledBack: res.rolledBack, reason: res.reason || 'applied' };
        }
      });

      return {
        agent: 'tirion-patch',
        mode: 'live',
        providerUsed: wrapped.providerUsed,
        applied: Boolean(wrapped.result?.applied),
        targetFile: triageBrief.targetFile,
        rule: triageBrief.rule,
        branchName,
        note: `Executed via ${wrapped.providerUsed || 'none'}`
      };
    },
    sonarGateFn: async () => {
      await sleep(opts.stepDelayMs);
      if (opts.dryRun) {
        return {
          agent: 'sonarqube-gate',
          mode: 'dry-run',
          branch: 'main',
          qualityGate: 'OK',
          rulesWeakened: false
        };
      }
      return await fetchLiveSonarGate({
        hostUrl: sonarHost,
        projectKey: sonarProject,
        token: sonarToken,
        branch: 'main'
      });
    }
  });

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Shift: ${result.shiftId} | Mode: ${opts.dryRun ? 'dry-run' : 'live'} | Status: ${result.status} | Resumed: ${result.resumed} (restarts: ${result.restartsCount})`);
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
