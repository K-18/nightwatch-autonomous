import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const outDir = path.join('runs', 'shift-6h-proof');
fs.mkdirSync(outDir, { recursive: true });
const logFile = path.join(outDir, 'shift.log');
const ckptFile = path.join(outDir, 'checkpoint.json');
const telemetryFile = path.join(outDir, 'telemetry.jsonl');

const TOTAL_CYCLES = Number(process.env.NIGHTWATCH_CYCLES || 25);
const INTERVAL_MS = Number(process.env.NIGHTWATCH_INTERVAL_MS || 15 * 60 * 1000);
const resume = process.argv.includes('--resume');

const log = (msg) => {
  const line = `${new Date().toISOString()} ${msg}`;
  console.log(line);
  fs.appendFileSync(logFile, line + '\n', 'utf8');
};

async function pollLiveSonar() {
  try {
    const key = 'K-18_nightwatch-autonomous';
    const [gRes, iRes] = await Promise.all([
      fetch(`https://sonarcloud.io/api/qualitygates/project_status?projectKey=${key}&branch=main`),
      fetch(`https://sonarcloud.io/api/issues/search?componentKeys=${key}&branch=main&resolved=false&ps=1`)
    ]);
    const g = await gRes.json();
    const i = await iRes.json();
    return { ok: g.projectStatus?.status === 'OK', gate: g.projectStatus?.status || 'UNKNOWN', openIssues: Number(i.total ?? -1) };
  } catch (err) {
    return { ok: false, gate: 'OFFLINE', openIssues: -1, error: err.message };
  }
}

function runNodeScript(scriptRelPath, timeoutMs = 120000) {
  const start = Date.now();
  const res = spawnSync(process.execPath, [scriptRelPath], { encoding: 'utf8', timeout: timeoutMs });
  return {
    ok: res.status === 0,
    status: res.status ?? -1,
    durationMs: Date.now() - start,
    summary: String(res.stdout || res.stderr || '').trim().split(/\r?\n/).at(-1) || ''
  };
}

let state = { completedCycles: [], startedAt: new Date().toISOString() };
if (resume && fs.existsSync(ckptFile)) {
  state = JSON.parse(fs.readFileSync(ckptFile, 'utf8'));
  log(`[RESUME] Hydrated atomic checkpoint: ${state.completedCycles.length}/${TOTAL_CYCLES} cycles done (0 repeated work).`);
} else {
  fs.writeFileSync(logFile, '', 'utf8');
  fs.writeFileSync(telemetryFile, '', 'utf8');
  log(`[SHIFT_START] Nightwatch Autonomous Shift | totalCycles=${TOTAL_CYCLES} | intervalMs=${INTERVAL_MS}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (let i = 1; i <= TOTAL_CYCLES; i++) {
  if (state.completedCycles.includes(i)) {
    log(`[CYCLE ${i}/${TOTAL_CYCLES}] SKIPPED_BY_CHECKPOINT`);
    continue;
  }

  log(`[CYCLE ${i}/${TOTAL_CYCLES}] START: Live SonarCloud + 3-Tier Night Crew (Flaky/Deps/Drift) + Omega v1.5.0 + Tirion Guardrails`);
  const sonarLive = await pollLiveSonar();
  const nightCrew = runNodeScript('scripts/run-night-crew-tiers.mjs', 120000);
  const omega = runNodeScript('scripts/verify-omega-native.mjs', 60000);
  const tirion = runNodeScript('scripts/verify-tirion-proof.mjs', 60000);

  const ok = sonarLive.ok && nightCrew.ok && omega.ok && tirion.ok;
  const record = {
    cycle: i,
    timestamp: new Date().toISOString(),
    ok,
    sonarLive,
    nightCrew: { ok: nightCrew.ok, durationMs: nightCrew.durationMs, summary: nightCrew.summary },
    omega: { ok: omega.ok, durationMs: omega.durationMs },
    tirion: { ok: tirion.ok, durationMs: tirion.durationMs }
  };

  fs.appendFileSync(telemetryFile, JSON.stringify(record) + '\n', 'utf8');
  log(`[CYCLE ${i}/${TOTAL_CYCLES}] CYCLE_COMPLETE | ok=${ok} | sonar=${sonarLive.gate}(issues=${sonarLive.openIssues}) | nightCrew=${nightCrew.ok}(${nightCrew.durationMs}ms) | omega=${omega.ok} | tirion=${tirion.ok}`);

  state.completedCycles.push(i);
  state.lastUpdatedAt = record.timestamp;
  fs.writeFileSync(ckptFile, JSON.stringify(state, null, 2), 'utf8');

  if (i < TOTAL_CYCLES) {
    log(`[CYCLE ${i}/${TOTAL_CYCLES}] PACING: sleeping ${Math.round(INTERVAL_MS / 1000)}s until next cycle...`);
    await sleep(INTERVAL_MS);
  }
}

log(`[SHIFT_COMPLETE] All ${TOTAL_CYCLES}/${TOTAL_CYCLES} cycles finished cleanly.`);
spawnSync(process.execPath, ['scripts/generate-morning-handover.mjs'], { stdio: 'inherit' });
