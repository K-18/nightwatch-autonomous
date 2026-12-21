import { loadLocalEnv } from './env-loader.js';
loadLocalEnv();
import { getCapabilityMeshStatus } from './capability-mesh.js';
import crypto from 'node:crypto';
import { getOmegaNativeTelemetry, createNightwatchOmegaWorkflow } from './omega-native-engine.js';
import { applyMultiFilePatch } from './multi-file-patcher.js';
import { runAsyncTestGate } from './async-ci-gate.js';
import { remediateNightCrewFindings, executeNightCrewAutoPR } from './night-crew-tiers.js';
import * as fs from 'node:fs';
import { dedupeCoffeeItems } from './coffee-dedup.js';
import { rebuildShiftState } from './handover-state.js';
import { scanWorkspaceIssues } from './multi-file-scanner.js';
import { runParallelPreflight, validatePatchSafety, writeShiftProvenance } from './advanced-ops.js';
import { runLocalQualityGate } from './local-gate.js';
import { isPidAlive, acquireFileLock, releaseFileLock } from './file-lock.js';
import { applyOllamaRealPatch } from './nightwatch-v4.js';
import { countOpenNightwatchBranches } from './nightwatch-v4.js';
import { runSafeBin } from './safe-exec.js';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { appendShiftLog, runResumableShift } from './pull-the-plug.js';
import { executeWithProviderFallback } from './provider-fallback.js';
import { acquireShiftLock, applyPatchWithRollback } from './security-invariants.js';
import { recallOmegaMemoryLessons, recordOmegaMemoryLesson, runOmegaTriageStep } from './omega-runtime.js';
import {
  checkDirtyTree,
  hasFailedLesson,
  parseShiftTimeline,
  recordLesson,
  renderCoffeeHandover,
  runPostPatchTestGate,
  snapshotFile
} from './shift-safety.js';

export const SIX_HOUR_MS = 6 * 60 * 60 * 1000;

export function parseHandoffArgs(argv = process.argv.slice(2)) {
  const opts = {
    targetDir: process.cwd(),
    runsDir: null,
    shiftId: null,
    resume: false,
    dryRun: false,
    rule: 'javascript:S2871',
    targetFile: 'src/strings.js',
    durationMs: SIX_HOUR_MS,
    maxCycles: 1,
    cooldownMs: 0,
    stepDelayMs: 0,
    testCmd: '',
    maxConsecutiveFailures: 3,
    json: false
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--resume') opts.resume = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--json') opts.json = true;
    else if ((arg === '--target' || arg === '--target-dir') && argv[i + 1]) opts.targetDir = argv[++i];
    else if (arg === '--runs-dir' && argv[i + 1]) opts.runsDir = argv[++i];
    else if (arg === '--shift-id' && argv[i + 1]) opts.shiftId = argv[++i];
    else if (arg === '--rule' && argv[i + 1]) opts.rule = argv[++i];
    else if (arg === '--file' && argv[i + 1]) opts.targetFile = argv[++i];
    else if (arg === '--duration-ms' && argv[i + 1]) opts.durationMs = Number(argv[++i]) || SIX_HOUR_MS;
    else if (arg === '--max-cycles' && argv[i + 1]) opts.maxCycles = Math.max(1, Number(argv[++i]) || 1);
    else if (arg === '--cooldown-ms' && argv[i + 1]) opts.cooldownMs = Math.max(0, Number(argv[++i]) || 0);
    else if (arg === '--step-delay-ms' && argv[i + 1]) opts.stepDelayMs = Math.max(0, Number(argv[++i]) || 0);
    else if (arg === '--test-cmd' && argv[i + 1]) opts.testCmd = argv[++i];
    else if (arg === '--max-failures' && argv[i + 1]) opts.maxConsecutiveFailures = Math.max(1, Number(argv[++i]) || 3);
  }

  opts.targetDir = resolve(opts.targetDir);
  opts.runsDir = opts.runsDir ? resolve(opts.runsDir) : join(opts.targetDir, 'runs');
  return opts;
}

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

async function fetchLiveSonarIssues({ hostUrl, projectKey, token, limit = 5, fallbackIssue, targetDir, runsDir, json = false }) {
  if (!projectKey) return { source: 'local_fallback', issues: [fallbackIssue] };
  const url = `${hostUrl.replace(/\/$/, '')}/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&resolved=false&ps=${limit}`;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  try {
    const preflight = targetDir ? await runParallelPreflight({ targetDir, runsDir }) : null;
    if (preflight && !json) console.log(`[NightWatch] Preflight (${preflight.durationMs}ms) | Git: ${preflight.gitCheck.ok} | Ollama: ${preflight.ollamaCheck.ok}`);
    const scannedIssues = targetDir ? scanWorkspaceIssues(targetDir) : [];
    if (targetDir && !json) console.log(`[NightWatch] Omega Triage scanned ${scannedIssues.length} multi-file issue(s): ${scannedIssues.map((x) => x.file + ':' + x.rule).join(', ') || 'none'}`);
    const res = await fetch(url, { headers });
    if (!res.ok) return { source: `sonar_http_${res.status}`, issues: [fallbackIssue] };
    const data = await res.json();
    const list = (data?.issues || []).map((top) => ({
      rule: top.rule || fallbackIssue.rule,
      targetFile: String(top.component || '').split(':').pop() || fallbackIssue.targetFile,
      severity: top.severity || 'MAJOR',
      message: top.message || fallbackIssue.message
    }));
    return {
      source: list.length > 0 ? 'sonarqube_live' : 'sonar_clean',
      issues: list.length > 0 ? list : [fallbackIssue]
    };
  } catch (err) {
    return { source: `sonar_error:${err?.message || 'fetch_failed'}`, issues: [fallbackIssue] };
  }
}

async function fetchLiveSonarGate({ hostUrl, projectKey, token, branch = 'main', targetDir, hasFailures = false }) {
  if (!projectKey || !token) {
    return {
      agent: 'sonarqube-gate',
      branch,
      qualityGate: hasFailures ? 'LOCAL_GATE_FAIL' : (targetDir ? runLocalQualityGate(targetDir).qualityGate : 'LOCAL_GATE_OK'),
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
    return {
      agent: 'sonarqube-gate',
      branch,
      qualityGate: data?.projectStatus?.status || 'ERROR',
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
  const lockHolder = `${opts.shiftId || 'shift'}-pid-${process.pid}`;
  let lock = acquireShiftLock(opts.runsDir, lockHolder);
  if (!lock.acquired) {
    const pidMatch = String(lock.holder || '').match(/pid-(\d+)/);
    const lockPid = pidMatch ? Number(pidMatch[1]) : null;
    if (lockPid && !isPidAlive(lockPid)) {
      fs.rmSync(join(opts.runsDir, '.nightwatch.lock'), { force: true });
      lock = acquireShiftLock(opts.runsDir, lockHolder);
    }
  }
  if (!lock.acquired) {
    throw new Error(`Another NightShift run holds lock in ${opts.runsDir} (${lock.holder})`);
  }

  const onSignal = (sig) => {
    try { lock.release(); } catch {}
    if (!opts.json) console.log(`\n[NightWatch] Received ${sig}, released lock cleanly.`);
    process.exit(sig === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  /* NIGHTWATCH_RESOLVE_SHIFT_DIR */
function resolveActiveShiftDir(runsDir, explicitId) {
  if (explicitId && fs.existsSync(join(runsDir, explicitId))) return join(runsDir, explicitId);
  if (!fs.existsSync(runsDir)) return null;
  const dirs = fs.readdirSync(runsDir).filter((d) => d.startsWith('shift-')).sort().reverse();
  return dirs.length ? join(runsDir, dirs[0]) : null;
}

/* NIGHTWATCH_SINGLE_SPINE_V2 */
  const omegaNativeTelemetry = getOmegaNativeTelemetry();
  const omegaWorkflowGraph = createNightwatchOmegaWorkflow({
    shiftId: opts.shiftId || 'auto',
    targetFile: opts.targetDir
  });
  const spineContext = {
    omegaNativeTelemetry,
    omegaWorkflowGraph,
    applyMultiFilePatch,
    runAsyncTestGate
  };
  if (!opts.json) console.log(`[NightWatch] Shift started | Mode: ${opts.dryRun ? 'dry-run' : 'live'} | Max cycles: ${opts.maxCycles} | Cooldown: ${opts.cooldownMs}ms`);

  try {
    const sonarHost = env.SONAR_HOST_URL || 'https://sonarcloud.io';
    const sonarProject = env.SONAR_PROJECT_KEY || '';
    const sonarToken = env.SONAR_TOKEN || '';
    const memoryPath = join(opts.targetDir, 'memory', 'lessons.json');
    const startedMs = Date.now();

    const fallbackIssue = {
      rule: opts.rule,
      targetFile: opts.targetFile,
      severity: 'HIGH',
      message: `Overnight check on ${opts.targetFile} (${opts.rule})`
    };

    const steps = [];
    /* NIGHTWATCH_RESUME_CYCLE_LOCK */
  if (opts.resume) {
    try {
      const dirs = fs.readdirSync(opts.runsDir).filter((d) => d.startsWith('shift-')).sort().reverse();
      for (const d of dirs) {
        const cpFile = join(opts.runsDir, d, 'checkpoint.json');
        if (!fs.existsSync(cpFile)) continue;
        const cp = JSON.parse(fs.readFileSync(cpFile, 'utf8'));
        if (cp && cp.status !== 'COMPLETED' && Number(cp.totalSteps) > 1) {
          opts.maxCycles = Math.max(1, Math.round((Number(cp.totalSteps) - 1) / 3));
          break;
        }
      }
    } catch {}
  }
  for (let c = 1; c <= opts.maxCycles; c += 1) {
      steps.push({ id: `cycle-${c}-omega-triage`, agent: 'omega-triage', cycle: c });
      steps.push({ id: `cycle-${c}-tirion-patch`, agent: 'tirion-patch', cycle: c });
      steps.push({ id: `cycle-${c}-sonarqube-gate`, agent: 'sonarqube-gate', cycle: c });
    }
    steps.push({ id: 'morning-handover', agent: 'morning-handover', cycle: opts.maxCycles });

    const coffeeItems = [];
    const memoryHits = [];
    let initialSonarGate = null;
    let consecutiveFailures = 0;
    let stopReason = 'COMPLETED_SHIFT';
    let lastGate = { branch: 'main', qualityGate: opts.dryRun ? 'OK' : 'UNCONFIGURED', rulesWeakened: false };
    let cooledDownCycle = 0;
    let hydrated = false;

    // On --resume, rebuild handover state from the checkpoint so pre-crash work is not lost.
    const hydrate = (state) => {
      if (hydrated) return;
      hydrated = true;
      const prior = rebuildShiftState(state?.results);
      coffeeItems.push(...prior.coffeeItems);
      consecutiveFailures = prior.consecutiveFailures;
      if (prior.stopReason !== 'COMPLETED_SHIFT') stopReason = prior.stopReason;
    };

    // Persist each tirion step's handover item in its checkpointed result.
    const withCoffee = (fn) => async (step, index, state) => {
      hydrate(state);
      const before = coffeeItems.length;
      const out = await fn(step, index, state);
      if (step.agent === 'tirion-patch' && coffeeItems.length > before && out && typeof out === 'object') {
        return { ...out, coffee: { ...coffeeItems[coffeeItems.length - 1] } };
      }
      return out;
    };

    const result = await runResumableShift({
      runsDir: opts.runsDir,
      shiftId: opts.shiftId || undefined,
      steps,
      autoResume: opts.resume,
      executeStepFn: withCoffee(async (step, _index, state) => {
        const logPath = join(opts.runsDir, state.shiftId, 'shift.log');

        if (step.id !== 'morning-handover') {
          if (Date.now() - startedMs >= opts.durationMs) {
            stopReason = 'TIME_BUDGET_REACHED';
            return { skipped: true, reason: stopReason };
          }
          if (consecutiveFailures >= opts.maxConsecutiveFailures) {
            stopReason = 'CIRCUIT_BREAKER_TRIPPED';
            return { skipped: true, reason: stopReason };
          }
        }

        if (step.agent === 'omega-triage') {
          await sleep(opts.stepDelayMs);
          if (opts.dryRun) {
            return await runOmegaTriageStep({ issue: fallbackIssue, env, dryRun: true });
          }
          const live = await fetchLiveSonarIssues({
            hostUrl: sonarHost,
            projectKey: sonarProject,
            token: sonarToken,
            limit: opts.maxCycles,
            fallbackIssue,
            targetDir: opts.targetDir,
            runsDir: opts.runsDir,
            json: opts.json
          });
          const picked = live.issues[(step.cycle - 1) % live.issues.length] || fallbackIssue;
          const recalledLessons = recallOmegaMemoryLessons(memoryPath, {
            targetFile: picked.targetFile,
            rule: picked.rule
          });
          if (recalledLessons.length > 0) {
            memoryHits.push({ cycle: step.cycle, count: recalledLessons.length, rule: picked.rule || 'unknown', revertedCount: recalledLessons.filter((l) => l.outcome === 'REVERTED').length });
            appendShiftLog(logPath, `MEMORY_HIT cycle=${step.cycle} count=${recalledLessons.length} rule=${picked.rule || 'unknown'}`);
          } else {
            appendShiftLog(logPath, `MEMORY_MISS cycle=${step.cycle} rule=${picked.rule || 'unknown'}`);
          }
          const omegaBrief = await runOmegaTriageStep({ issue: picked, env, dryRun: false, recalledLessons });
          return { ...omegaBrief, mode: 'live', source: live.source };
        }

        if (step.agent === 'tirion-patch') {
          await sleep(opts.stepDelayMs);
          const triage = state.results[`cycle-${step.cycle}-omega-triage`] || fallbackIssue;
          const branchName = `nightwatch/fix-${String(triage.rule || 'issue').replace(/[^a-zA-Z0-9_-]/g, '-')}`;

          if (hasFailedLesson(memoryPath, triage.targetFile, triage.rule)) {
            coffeeItems.push({
              bucket: 'YELLOW',
              targetFile: triage.targetFile,
              rule: triage.rule,
              reason: 'Skipped because memory/lessons.json recorded a prior test-failing revert on this file/rule'
            });
            return { applied: false, skippedByMemory: true, branchName };
          }

          const dirty = checkDirtyTree(opts.targetDir);
          if (!opts.dryRun && dirty.isGitRepo && !dirty.clean) {
            coffeeItems.push({
              bucket: 'YELLOW',
              targetFile: triage.targetFile,
              rule: triage.rule,
              reason: `Skipped because git working tree is dirty (${dirty.dirtyFiles.length} file(s))`
            });
            return { applied: false, skippedDirtyTree: true, branchName };
          }

          if (opts.dryRun) {
            coffeeItems.push({
              bucket: 'GREEN',
              targetFile: triage.targetFile,
              rule: triage.rule,
              providerUsed: 'dry_run',
              branchName
            });
            return { applied: true, providerUsed: 'dry_run', branchName };
          }

          const targetPath = join(opts.targetDir, triage.targetFile);
          const snap = snapshotFile(targetPath);

          const wrapped = await executeWithProviderFallback(triage, {
            primaryFn: async () => {
              const prompt = `Fix ${triage.rule} in ${triage.targetFile}: ${triage.message}`;
              if (process.env.OLLAMA_MODEL) {
                const maxOpenBranches = Number(process.env.NIGHTWATCH_MAX_OPEN_BRANCHES || 3);
                const openBranches = countOpenNightwatchBranches(opts.targetDir);
                if (openBranches >= maxOpenBranches) {
                  return { ok: false, applied: false, reason: `open_branch_cap_reached_${openBranches}_of_${maxOpenBranches}` };
                }
                const shiftDir = opts.runsDir;
                const lock = acquireFileLock(shiftDir, triage.targetFile, 'tirion-patch');
                if (!lock.ok) {
                  return { ok: false, applied: false, reason: lock.reason };
                }
                try {
                  const patched = await applyOllamaRealPatch({
                    targetDir: opts.targetDir,
                    targetFile: triage.targetFile,
                    rule: triage.rule,
                    message: triage.message,
                    model: process.env.OLLAMA_MODEL,
                    baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434/v1'
                  });
                  if (patched.applied) {
                    const afterContent = readFileSync(targetPath, 'utf8');
                    const safety = validatePatchSafety(targetPath, snap.content, afterContent);
                    if (!safety.ok) {
                      writeFileSync(targetPath, snap.content, 'utf8');
                      return { ok: false, applied: false, reason: safety.reason };
                    }
                  }
                  if (!patched.applied && !patched.noOp) {
                    snapshotFile(targetPath) && writeFileSync(targetPath, snap.content, 'utf8');
                  }
                  return patched;
                } finally {
                  releaseFileLock(shiftDir, triage.targetFile);
                }
              }
              const stdout = runSafeBin('tirion', ['--prompt', prompt], {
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

          if (wrapped.providerUsed && wrapped.providerUsed !== 'primary_llm' && wrapped.providerUsed !== 'tirion' && !String(wrapped.providerUsed).startsWith('ollama/')) {
            appendShiftLog(logPath, `PROVIDER_FALLBACK used=${wrapped.providerUsed} attempts=${JSON.stringify(wrapped.attempts)}`);
          }
          if (!wrapped.result?.applied) {
            consecutiveFailures += 1;
            coffeeItems.push({
              bucket: 'YELLOW',
              targetFile: triage.targetFile,
              rule: triage.rule,
              reason: wrapped.result?.reason || 'No patch applied'
            });
            if (opts.cooldownMs > 0) {
              cooledDownCycle = step.cycle;
              appendShiftLog(logPath, `PATCH_FAILED provider=${wrapped.providerUsed} reason=${wrapped.result?.reason || 'unknown'}`);
              appendShiftLog(logPath, `COOLDOWN_WAIT ms=${opts.cooldownMs} reason=patch_not_applied`);
              await sleep(opts.cooldownMs);
            }
            return { applied: false, providerUsed: wrapped.providerUsed, branchName };
          }

          if (opts.testCmd) {
            const gate = runPostPatchTestGate(opts.targetDir, opts.testCmd);
            if (!gate.passed) {
              snap.revert();
              consecutiveFailures += 1;
              recordOmegaMemoryLesson(memoryPath, {
                targetFile: triage.targetFile,
                rule: triage.rule,
                outcome: 'REVERTED',
                reason: gate.reason || 'TEST_FAILED'
              });
              coffeeItems.push({
                bucket: 'RED',
                targetFile: triage.targetFile,
                rule: triage.rule,
                providerUsed: wrapped.providerUsed,
                reason: gate.reason || 'TEST_FAILED'
              });
              return { applied: false, reverted: true, reason: gate.reason, branchName };
            }
          }

          consecutiveFailures = 0;
          coffeeItems.push({
            bucket: 'GREEN',
            targetFile: triage.targetFile,
            rule: triage.rule,
            providerUsed: wrapped.providerUsed,
            branchName
          });
          return { applied: true, providerUsed: wrapped.providerUsed, branchName };
        }

        if (step.agent === 'sonarqube-gate') {
          await sleep(opts.stepDelayMs);
          lastGate = opts.dryRun
            ? { agent: 'sonarqube-gate', branch: 'main', qualityGate: 'OK', rulesWeakened: false }
            : await fetchLiveSonarGate({
                hostUrl: sonarHost,
                projectKey: sonarProject,
                token: sonarToken,
                branch: 'main',
                targetDir: opts.targetDir,
                hasFailures: coffeeItems.some((i) => i.bucket === 'RED') || consecutiveFailures > 0
              });
          if (opts.cooldownMs > 0 && cooledDownCycle !== step.cycle) {
            const waitMs = Math.min(opts.cooldownMs, opts.durationMs - (Date.now() - startedMs));
            if (waitMs > 0) {
              const reason = step.cycle < opts.maxCycles ? 'cycle_pacing' : 'final_cycle_pacing';
              appendShiftLog(logPath, `COOLDOWN_WAIT ms=${waitMs} reason=${reason} cycle=${step.cycle}`);
              if (!opts.json) console.log(`[NightWatch] Cycle ${step.cycle}/${opts.maxCycles} done -> pacing ${Math.round(waitMs / 1000)}s (${reason})`);
              await sleep(waitMs);
            }
          }
          return lastGate;
        }

        if (step.agent === 'morning-handover') {
      /* NIGHTWATCH_CLI_TIERS_HOOK */
      try {
        const shiftFolder = resolveActiveShiftDir(opts.runsDir, opts.shiftId);
        if (shiftFolder && fs.existsSync(shiftFolder)) {
          fs.writeFileSync(
            join(shiftFolder, 'omega-workflow.json'),
            JSON.stringify({
              telemetry: spineContext.omegaNativeTelemetry,
              workflow: spineContext.omegaWorkflowGraph
            }, null, 2),
            'utf8'
          );
        }
        if (opts.testCmd) {
          const asyncGate = await spineContext.runAsyncTestGate({
            cwd: opts.targetDir,
            testCmd: opts.testCmd,
            timeoutMs: 60000
          });
          if (!opts.json) {
            console.log(`[NightWatch] Async CI Gate: ${asyncGate.status} (${asyncGate.durationMs}ms)`);/* NIGHTWATCH_SPINE_RECEIPT */
          /* NIGHTWATCH_CAPABILITY_MESH_HOOK */
          if (shiftFolder) {
            const meshStatus = getCapabilityMeshStatus();
            fs.writeFileSync(join(shiftFolder, 'capability-mesh.json'), JSON.stringify(meshStatus, null, 2), 'utf8');
          }
          if (shiftFolder) {
            const payload = {
              generatedAt: new Date().toISOString(),
              omegaNative: spineContext.omegaNativeTelemetry.nativeOmega,
              workflowId: spineContext.omegaWorkflowGraph.id,
              asyncGate: { status: asyncGate.status, exitCode: asyncGate.exitCode, durationMs: asyncGate.durationMs }
            };
            const sha256 = crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
            fs.writeFileSync(join(shiftFolder, 'spine-receipt.json'), JSON.stringify({ ...payload, sha256 }, null, 2), 'utf8');
          }
          }
        }
      } catch (spineErr) {
        if (!opts.json) console.warn('[NightWatch] Spine handover telemetry warning:', spineErr.message);
      }
      try {
        const tierReport = await executeNightCrewAutoPR({
          targetDir: opts.targetDir,
          dryRun: opts.dryRun,
          pushBranch: !opts.dryRun && Boolean(process.env.GITHUB_TOKEN || process.env.GH_TOKEN),
          openPr: !opts.dryRun && Boolean(process.env.GITHUB_TOKEN || process.env.GH_TOKEN),
          flakyRuns: 1
        });
        const activeDir = resolveActiveShiftDir(opts.runsDir, opts.shiftId);
        const tierOut = activeDir ? join(activeDir, 'tiers-report.json') : null;
        if (tierOut) {
          fs.writeFileSync(tierOut, JSON.stringify(tierReport, null, 2), 'utf8');
        }
        if (!opts.json) {
          console.log(`[NightWatch] 3-Tier Night Crew complete | actions=${tierReport.actionsCount} | dryRun=${opts.dryRun}`);
        }
      } catch (tierErr) {
        if (!opts.json) console.warn('[NightWatch] 3-Tier Night Crew skipped:', tierErr.message);
      }
          const shiftDir = join(opts.runsDir, state.shiftId);
          mkdirSync(shiftDir, { recursive: true });
          const timeline = parseShiftTimeline(logPath);
          const { markdown, html } = renderCoffeeHandover({
            shiftId: state.shiftId,
            mode: opts.dryRun ? 'dry-run' : 'live',
            stopReason,
            sonarGate: lastGate,
            items: dedupeCoffeeItems(coffeeItems),
            timeline
          });
          const mdPath = join(shiftDir, 'MORNING_HANDOVER.md');
      try {
            writeShiftProvenance(shiftDir, { shiftId: String(shiftDir).split(/[\\/]/).pop(), status: 'COMPLETED', qualityGate: lastGate?.qualityGate || 'LOCAL_GATE_OK' });
          } catch (e) {
            console.error('[NightWatch] provenance error:', e.message);
          }
          const htmlPath = join(shiftDir, 'morning-report.html');
          writeFileSync(mdPath, markdown, 'utf8');
          writeFileSync(htmlPath, html, 'utf8');
          return { ok: true, mdPath, htmlPath, stopReason, qualityGate: lastGate.qualityGate };
        }

        return { ok: true };
      })
    });

    const summary = { ...result, stopReason, qualityGate: lastGate.qualityGate, coffeeItemCount: coffeeItems.length };
    if (opts.json) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log(`Shift: ${summary.shiftId} | Mode: ${opts.dryRun ? 'dry-run' : 'live'} | Gate: ${summary.qualityGate} | Stop: ${summary.stopReason}`);
      console.log(`Log: ${summary.logPath}`);
    }
    return summary;
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    lock.release();
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runNightShiftCli().catch((err) => {
    console.error('NightShift CLI failed:', err);
    process.exit(1);
  });
}
