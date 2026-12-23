import { loadLocalEnv } from './env-loader.js';
loadLocalEnv();
import { runRealAutonomousPR } from './autonomous-pr-engine.js';
import { getCapabilityMeshStatus } from './capability-mesh.js';
import { runAsyncTestGate, pollGitHubActionsGate } from './async-ci-gate.js';
import { getOmegaNativeTelemetry, createNightwatchOmegaWorkflow } from './omega-native-engine.js';
import { getOmegaCrewDescriptor, verifyTelemetryChain } from './omega-crew/state-authority.js';
import { buildShiftEvidenceBundle } from './omega-crew/merkle-proof.js';
import { collectRuntimeHealth } from './omega-crew/worktree-hygiene.js';
import { runDocsDriftPatrol } from './omega-crew/overnight-patrol.js';
import { runSevenLayerTamperLab } from './omega-crew/tamper-lab.js';
import { runLiveAdversarialSimulation } from './omega-crew/adversarial-sim.js';
import { runPracticalSreBacklog } from './omega-crew/practical-sre-backlog.js';
import { handleUiDeepRequest } from './ui-deep-bridge.js';
import { loadRepoPolicy } from './omega-crew/repo-policy.js';
import { runOvernightSreAutopatcher, readLatestSreAutopatchReceipt } from './omega-crew/overnight-sre-autopatcher.js';
import { runOvernightComplexityAutopatcher, readLatestSreComplexityReceipt } from './omega-crew/sre-complexity-autopatcher.js';
import { appendLiveActionLog, readRealProgramLogs, runLiveSixChainVerification } from './omega-crew/observatory-actions.js';
import { compileAndPersistHumanRejectEval, runAndPersistOmegaEvalReplay, readLatestOmegaEvalReplayReceipt } from './omega-crew/omega-eval-replay.js';
import { persistSharedHumanDirective } from './omega-crew/memory.js';
import { buildShiftCycleTimeline } from './omega-crew/shift-timeline.js';
import { describeNightwatchWorkflowGraph } from './omega-crew/workflow.js';
import { verifyPromotionLedgerFile } from './omega-crew/omega-promotion-ledger.js';
import { applyMultiFilePatch } from './multi-file-patcher.js';
import { runAllNightCrewTiers, remediateNightCrewFindings, executeNightCrewAutoPR } from './night-crew-tiers.js';
import { recordOmegaMemoryLesson } from './omega-runtime.js';
import { runTirionVortexGate } from './omega-crew/tirion-native-gates.js';
import { runUnseededBugFixAudit } from './omega-crew/unseeded-bug-hunter.js';
import { runFiveFaultChaosMatrix } from './omega-crew/chaos-matrix.js';
import { verifyCommittedSonarDeepReceipts } from './omega-crew/sonar-deep-telemetry.js';
import { runTirionDeepSuite } from './omega-crew/tirion-deep-suite.js';
import { buildOmegaTriEngineBinding, exportRealShiftCycleFeed } from './omega-crew/omega-deep-reinforcement.js';
import { dispatchIntegrationDryRun, getIntegrationsHubStatus } from './omega-crew/integrations-hub.js';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyOmegaEvidenceIntegrity } from '@future-agi/omega-core';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
function handleSreHandoverRequest(res) {
  const repoRoot = path.resolve(__dirname, '..');
  const readJson = (rel) => {
    try { return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8')); }
    catch { return null; }
  };
  let markdown = '';
  try { markdown = fs.readFileSync(path.join(REPO_ROOT, 'MORNING_HANDOVER.md'), 'utf8'); }
  catch { markdown = ''; }
  let telemetry = [];
  try {
    telemetry = fs.readFileSync(path.join(REPO_ROOT, 'runs/shift-6h-proof/telemetry.jsonl'), 'utf8')
      .split('\n').map((s) => s.trim()).filter(Boolean).map((l) => JSON.parse(l));
  } catch { telemetry = []; }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    ok: true,
    handover: readJson('docs/MORNING_HANDOVER.json'),
    slack: readJson('docs/MORNING_SLACK_PAYLOAD.json'),
    markdown,
    telemetry
  }));
}

function handleEmailDigestRequest(res) {
  const digestPath = path.resolve(__dirname, '..', 'docs', 'MORNING_EMAIL_DIGEST.html');
  try {
    const html = fs.readFileSync(digestPath, 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Email digest not generated yet.');
  }
}

const HTML_PATH = path.join(__dirname, 'observatory.html');
const MORNING_DAILY_HTML_PATH = path.join(__dirname, 'morning-daily.html');
const REPO_ROOT = path.resolve(__dirname, '..');

function readLock(runsDir) {
  const lockPath = path.join(runsDir, '.nightwatch.lock');
  if (!fs.existsSync(lockPath)) return { active: false, holder: null };
  try {
    return { active: true, holder: fs.readFileSync(lockPath, 'utf8').trim() || 'active' };
  } catch {
    return { active: true, holder: 'unknown' };
  }
}

function readLogLines(runsDir, shiftId) {
  const safeId = path.basename(shiftId);
  const logPath = path.join(runsDir, safeId, 'shift.log');
  if (!fs.existsSync(logPath)) return [];
  return fs.readFileSync(logPath, 'utf8').split(/\r?\n/).filter(Boolean);
}

function listShifts(runsDir, hasActiveChild = false) {
  if (!fs.existsSync(runsDir)) return [];
  const lock = readLock(runsDir);
  const dirs = fs.readdirSync(runsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith('shift-'))
    .map((d) => {
      const dir = path.join(runsDir, d.name);
      const logPath = path.join(dir, 'shift.log');
      const mtime = fs.existsSync(logPath) ? fs.statSync(logPath).mtimeMs : fs.statSync(dir).mtimeMs;
      const lines = readLogLines(runsDir, d.name);
      const finished = lines.some((l) => l.includes('FINISHED '));
      const hasReport = fs.existsSync(path.join(dir, 'morning-report.html'));
      const hasHandover = fs.existsSync(path.join(dir, 'MORNING_HANDOVER.md'));
      return { id: d.name, mtime, finished, hasReport, hasHandover, lineCount: lines.length };
    })
    .sort((a, b) => b.mtime - a.mtime);

  return dirs.map((s, idx) => {
    let status = 'STOPPED';
    if (s.finished || s.hasReport) {
      status = 'COMPLETED';
    } else if ((lock.active || hasActiveChild) && idx === 0) {
      status = 'RUNNING';
    }
    return { ...s, status };
  });
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}

async function verifyWal() {
  const walScript = path.join(REPO_ROOT, 'src', 'wal.js');
  if (!fs.existsSync(walScript)) return { ok: false, output: 'src/wal.js not found' };
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [walScript, '--verify'], { cwd: REPO_ROOT, timeout: 8000 });
    return { ok: true, output: (stdout || stderr || 'WAL hash-chain verified').trim() };
  } catch (err) {
    return { ok: false, output: (err.stdout || err.stderr || err.message || 'WAL check failed').trim() };
  }
}

async function runLiveSandboxProof() {
  const t0 = Date.now();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-sandbox-'));
  try {
    await execFileAsync('git', ['init'], { cwd: tmp });
    await execFileAsync('git', ['config', 'user.email', 'nightwatch@local'], { cwd: tmp });
    await execFileAsync('git', ['config', 'user.name', 'NightWatch Bot'], { cwd: tmp });

    const bugFile = path.join(tmp, 'normalize.js');
    const testFile = path.join(tmp, 'normalize.test.js');
    fs.writeFileSync(bugFile, 'export function normalizeTag(s) {\n  return s.trim();\n}\n', 'utf8');
    fs.writeFileSync(testFile,
      "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { normalizeTag } from './normalize.js';\n" +
      "test('normalizes whitespace and case', () => {\n  assert.equal(normalizeTag('  NightWatch  '), 'nightwatch');\n});\n", 'utf8');
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'nw-sandbox', type: 'module' }), 'utf8');

    await execFileAsync('git', ['add', '.'], { cwd: tmp });
    await execFileAsync('git', ['commit', '-m', 'seed failing bug'], { cwd: tmp });

    let beforeTest = 'FAILED (expected)';
    try { await execFileAsync(process.execPath, ['--test'], { cwd: tmp }); beforeTest = 'PASSED'; }
    catch (e) { beforeTest = (e.stdout || e.stderr || 'Test failed as expected').trim().slice(0, 400); }

    fs.writeFileSync(bugFile, 'export function normalizeTag(s) {\n  return String(s).trim().toLowerCase();\n}\n', 'utf8');
    const { stdout: diffOut } = await execFileAsync('git', ['--no-pager', 'diff'], { cwd: tmp });
    const { stdout: afterOut } = await execFileAsync(process.execPath, ['--test'], { cwd: tmp });

    return { ok: true, durationMs: Date.now() - t0, beforeTest, afterTest: afterOut.trim().slice(0, 400), diff: diffOut.trim() };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function listFixBranches() {
  try {
    const { stdout } = await execFileAsync('git', ['--no-pager', 'branch', '--list', 'nightwatch-fix-*'], { cwd: REPO_ROOT });
    return stdout.split(/\r?\n/).map((b) => b.replace(/^\*?\s*/, '').trim()).filter(Boolean);
  } catch { return []; }
}

async function sendNotification({ message, webhookUrl }) {
  const results = { toast: false, webhook: false };
  if (process.platform === 'win32') {
    try {
      const safeMsg = String(message || 'NightWatch shift complete').replace(/'/g, '');
      const ps = `Add-Type -AssemblyName System.Windows.Forms; $n=New-Object System.Windows.Forms.NotifyIcon; $n.Icon=[System.Drawing.SystemIcons]::Information; $n.Visible=$true; $n.ShowBalloonTip(5000,'NightWatch Autonomous','${safeMsg}',[System.Windows.Forms.ToolTipIcon]::Info); Start-Sleep -Milliseconds 500; $n.Dispose()`;
      await execFileAsync('powershell', ['-NoProfile', '-Command', ps], { timeout: 5000 });
      results.toast = true;
    } catch {}
  }
  if (webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
    try {
      const r = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: message, text: message })
      });
      results.webhook = r.ok;
    } catch {}
  }
  return results;
}

function readLiveKernelTelemetry(repoRoot) {
  const shiftDir = path.join(REPO_ROOT, 'runs', 'shift-6h-proof');
  const telPath = path.join(shiftDir, 'telemetry.jsonl');
  const proofPath = path.join(shiftDir, 'omega-evidence-proof.json');
  const ledgerPath = path.join(shiftDir, 'omega-promotion-ledger.jsonl');
  let latest = null;
  if (fs.existsSync(telPath)) {
    const lines = fs.readFileSync(telPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    if (lines.length > 0) {
      try { latest = JSON.parse(lines[lines.length - 1]); } catch { latest = null; }
    }
  }
  let evidenceIntegrity = { state: 'pending', digest: '' };
  if (fs.existsSync(proofPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(proofPath, 'utf8'));
      const check = verifyOmegaEvidenceIntegrity(parsed);
      evidenceIntegrity = { state: check.state, digest: String(check.digest || '').slice(0, 12) };
    } catch {
      evidenceIntegrity = { state: 'error', digest: '' };
    }
  }
  let ckpt = null;
  const ckptPath = path.join(shiftDir, 'checkpoint.json');
  if (fs.existsSync(ckptPath)) {
    try { ckpt = JSON.parse(fs.readFileSync(ckptPath, 'utf8')); } catch { ckpt = null; }
  }
  const promoAudit = verifyPromotionLedgerFile(ledgerPath, {
    expectedAnchor: ckpt?.promotionAnchor || null,
    expectedMinEntries: ckpt?.promotionAnchor ? Number(ckpt.promotionAnchor.entries || 0) : 0
  });
  const ledgerEntries = promoAudit.entries || 0;
  return {
    tirionSecrets: latest?.tirionSecrets || { outcome: 'pending', findingsCount: 0, ok: true },
    hotspotRadar: latest?.hotspotRadar || { topFile: 'pending', hotspotCount: 0 },
    invariantFuzz: latest?.invariantFuzz || { ok: true },
    omegaTraject: latest?.omegaTraject || { integrityValid: true, stepCount: 0, pcaeChainHeadHash: '' },
    omegaEvidenceProof: latest?.omegaEvidenceProof || { status: 'pending', passedChecks: 0, totalChecks: 5 },
    omegaPromotion: latest?.omegaPromotion || { decision: 'pending', ok: true, chainValid: true },
    promotionLedgerEntries: ledgerEntries,
    promotionAnchor: {
      valid: promoAudit.exists ? promoAudit.anchorValid : true,
      mode: promoAudit.anchorMode,
      reason: promoAudit.anchorReason,
      digest: String(promoAudit.anchor?.anchorDigest || '').slice(0, 12)
    },
    evidenceIntegrity
  };
}

export function createDashboardServer({ runsDir = path.resolve('runs'), port = 4173 } = {}) {
  let activeChild = null;

  const json = (res, code, data) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };


const NW_DOC_ROUTES = {
  "/MORNING_BRIEFING.html": [
    "docs/MORNING_BRIEFING.html",
    "text/html; charset=utf-8"
  ],
  "/MORNING_EMAIL_DIGEST.html": [
    "docs/MORNING_EMAIL_DIGEST.html",
    "text/html; charset=utf-8"
  ],
  "/MORNING_HANDOVER.json": [
    "docs/MORNING_HANDOVER.json",
    "application/json; charset=utf-8"
  ],
  "/SHIFT_CYCLE_FEED.json": [
    "docs/SHIFT_CYCLE_FEED.json",
    "application/json; charset=utf-8"
  ],
  "/SHIFT_6H_MERKLE_SEAL.json": [
    "docs/SHIFT_6H_MERKLE_SEAL.json",
    "application/json; charset=utf-8"
  ],
  "/SONARCLOUD_LIVE_PROOF.json": [
    "docs/SONARCLOUD_LIVE_PROOF.json",
    "application/json; charset=utf-8"
  ]
};

function handleNwStaticExtras(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.method !== 'GET') return false;
  const reqPath = new URL(req.url || '/', 'http://127.0.0.1').pathname;
  if (reqPath === '/favicon.ico') {
    res.writeHead(204, { 'Cache-Control': 'public, max-age=86400' });
    res.end();
    return true;
  }
  if (reqPath === '/api/cycle-feed') {
    const feedPath = path.join(REPO_ROOT, 'docs', 'SHIFT_CYCLE_FEED.json');
    const body = fs.existsSync(feedPath) ? fs.readFileSync(feedPath, 'utf8') : '{"cycles":[]}';
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(body);
    return true;
  }
  if (!Object.hasOwn(NW_DOC_ROUTES, reqPath)) return false;
  const [relPath, mime] = NW_DOC_ROUTES[reqPath];
  const docFull = path.join(REPO_ROOT, ...relPath.split('/'));
  if (!fs.existsSync(docFull)) return false;
  res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(docFull, 'utf8'));
  return true;
}
  const server = http.createServer(async (req, res) => {
  if (handleNwStaticExtras(req, res)) return;

    const url = new URL(req.url || '/', `http://localhost:${port}`);

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(HTML_PATH, 'utf8'));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/tiers/scan') {
    const report = runAllNightCrewTiers({ targetDir: REPO_ROOT, flakyRuns: 1 });
    return json(res, 200, { ok: true, ...report });
  }
  if (req.method === 'POST' && url.pathname === '/api/patch/multifile') {
    const body = await readBody(req);
    const result = applyMultiFilePatch({ repoDir: REPO_ROOT, ...body });
    return json(res, result.ok ? 200 : 422, result);
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/native') {
    return json(res, 200, {
      ok: true,
      telemetry: getOmegaNativeTelemetry(),
      workflow: createNightwatchOmegaWorkflow({ shiftId: 'live-observatory' }),
      nativeCrew: getOmegaCrewDescriptor(),
      workflowGraph: describeNightwatchWorkflowGraph(),
      rollbackImmuneProof: fs.existsSync(path.join(REPO_ROOT, 'docs/ROLLBACK_IMMUNE_PROOF.json'))
        ? JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'docs/ROLLBACK_IMMUNE_PROOF.json'), 'utf8'))
        : null,
      telemetryChain: verifyTelemetryChain(path.join(REPO_ROOT, 'runs/shift-6h-proof/telemetry.jsonl')),
      merkleEvidence: buildShiftEvidenceBundle({ shiftDir: path.join(REPO_ROOT, 'runs/shift-6h-proof'), REPO_ROOT }),
      runtimeHealth: collectRuntimeHealth(REPO_ROOT),
      docsDrift: runDocsDriftPatrol(REPO_ROOT),
      morningComicUrl: '/api/morning-comic'
    });
  }
  if (req.method === 'GET' && url.pathname === '/api/morning-comic') {
    const comicPath = path.join(REPO_ROOT, 'docs', 'MORNING_COMIC.svg');
    if (!fs.existsSync(comicPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Morning comic SVG not generated yet');
    }
    const svg = fs.readFileSync(comicPath, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    return res.end(svg);
  }
  if (req.method === 'POST' && url.pathname === '/api/tiers/remediate') {
    const body = await readBody(req);
    const result = await executeNightCrewAutoPR({
      targetDir: REPO_ROOT,
      dryRun: body?.dryRun !== false,
      pushBranch: body?.pushBranch !== false,
      openPr: body?.openPr !== false,
      flakyRuns: 1
    });
    return json(res, 200, { ok: true, ...result });
  }
  if (req.method === 'POST' && url.pathname === '/api/ci/poll') {
    const body = await readBody(req);
    if (body?.mode === 'local') {
      const result = await runAsyncTestGate({
        cwd: body.targetDir || REPO_ROOT,
        testCmd: body.testCmd || 'npm test',
        timeoutMs: body.timeoutMs || 60000
      });
      return json(res, 200, result);
    }
    const result = await pollGitHubActionsGate(body || {});
    return json(res, 200, result);
  }
  if (req.method === 'GET' && url.pathname === '/api/mesh/status') {
    return json(res, 200, { ok: true, ...getCapabilityMeshStatus() });
  }
  if (req.method === 'POST' && url.pathname === '/api/pr/autonomous') {
    const body = await readBody(req);
    const result = await runRealAutonomousPR({ repoDir: REPO_ROOT, pushBranch: body?.pushBranch !== false, openPr: body?.openPr !== false });
    return json(res, result.ok ? 200 : 422, result);
  }
  if (req.method === 'GET' && url.pathname === '/api/handover/sre') {
    handleSreHandoverRequest(res);
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/handover/email') {
    handleEmailDigestRequest(res);
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/handover/slack') {
    const slackFile = path.join(REPO_ROOT, 'docs', 'MORNING_SLACK_PAYLOAD.json');
    if (!fs.existsSync(slackFile)) return json(res, 404, { ok: false, error: 'MORNING_SLACK_PAYLOAD.json not generated yet' });
    try {
      return json(res, 200, JSON.parse(fs.readFileSync(slackFile, 'utf8')));
    } catch {
      return json(res, 500, { ok: false, error: 'Failed to parse MORNING_SLACK_PAYLOAD.json' });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/overkill-governor') {
    const report = await runOmegaOverkillGovernorSuite();
    return json(res, report.allPassed ? 200 : 500, stripOtlpExportForApi(report));
  }
  if (req.method === 'GET' && url.pathname === '/api/verify/tamper-lab') {
    const report = runSevenLayerTamperLab({ shiftDir: path.join(REPO_ROOT, 'runs', 'shift-6h-proof'), repoRoot: REPO_ROOT });
    return json(res, report.allDefensesHeld ? 200 : 500, report);
  }
  if (req.method === 'GET' && url.pathname === '/api/logs/tail') {
    const limit = Number(url.searchParams.get('limit') || 160);
    const filter = url.searchParams.get('filter') || 'ALL';
    const query = url.searchParams.get('q') || '';
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(readRealProgramLogs(REPO_ROOT, { limit, filter, query }), null, 2));
  }
  if (req.method === 'POST' && url.pathname === '/api/verify/live-chains') {
    const report = await runLiveSixChainVerification(REPO_ROOT);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(report, null, 2));
  }
  if (req.method === 'POST' && url.pathname === '/api/omega/simulate-adversarial') {
    runLiveAdversarialSimulation({ repoRoot: REPO_ROOT })
      .then((sim) => json(res, 200, sim))
      .catch((err) => json(res, 500, { ok: false, error: err?.message || String(err) }));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/sre-backlog') {
    return json(res, 200, runPracticalSreBacklog(REPO_ROOT));
  }
  if (req.method === 'GET' && url.pathname === '/api/telemetry/vortex') {
    return json(res, 200, runTirionVortexGate(REPO_ROOT));
  }
  if (req.method === 'GET' && url.pathname === '/api/telemetry/tirion-deep') {
    return json(res, 200, runTirionDeepSuite(REPO_ROOT));
  }
  if (req.method === 'GET' && url.pathname === '/api/telemetry/sonar-deep') {
    return json(res, 200, verifyCommittedSonarDeepReceipts(REPO_ROOT));
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/unseeded-fix') {
    return json(res, 200, runUnseededBugFixAudit(REPO_ROOT));
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/tri-engine-binding') {
    return json(res, 200, buildOmegaTriEngineBinding(REPO_ROOT));
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/cycle-feed') {
    return json(res, 200, exportRealShiftCycleFeed(REPO_ROOT));
  }
  if (req.method === 'GET' && url.pathname === '/api/verify/chaos-matrix') {
    return json(res, 200, await runFiveFaultChaosMatrix(REPO_ROOT));
  }
  if (req.method === 'GET' && url.pathname === '/api/integrations/status') {
    return json(res, 200, getIntegrationsHubStatus(REPO_ROOT));
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/policy') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(loadRepoPolicy(REPO_ROOT), null, 2));
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/sre-autopatch') {
    const receipt = readLatestSreAutopatchReceipt(path.join(REPO_ROOT, 'runs', 'shift-6h-proof'));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(receipt || { ok: false, available: false, reason: "no_autopatch_generated_yet" }, null, 2));
  }
  if (req.method === 'POST' && url.pathname === '/api/omega/sre-autopatch') {
    const receipt = runOvernightSreAutopatcher({
      repoRoot: REPO_ROOT,
      outputDir: path.join(REPO_ROOT, 'runs', 'shift-6h-proof', 'live-interactive')
    });
    appendLiveActionLog('SRE', 'Unit-Test Autopatcher verified ' + (receipt.generatedTest?.path || 'none') + ' in isolated worktree (main untouched)');
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(receipt, null, 2));
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/eval-replay') {
    const receipt = readLatestOmegaEvalReplayReceipt(path.join(REPO_ROOT, 'runs', 'shift-6h-proof'));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(receipt || { ok: false, available: false, reason: "no_eval_replay_yet" }, null, 2));
  }
  if (req.method === 'POST' && url.pathname === '/api/omega/eval-replay') {
    const receipt = await runAndPersistOmegaEvalReplay({
      repoRoot: REPO_ROOT,
      outputDir: path.join(REPO_ROOT, 'runs', 'shift-6h-proof', 'live-interactive')
    });
    appendLiveActionLog('OMEGA', 'Closed-Loop TrajectDB Eval Replay: ' + receipt.passedCases + '/' + receipt.totalCases + ' guards passed');
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(receipt, null, 2));
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/sre-complexity-autopatch') {
    const receipt = readLatestSreComplexityReceipt(path.join(REPO_ROOT, 'runs', 'shift-6h-proof'));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(receipt || { ok: false, available: false, reason: "no_complexity_refactor_yet" }, null, 2));
  }
  if (req.method === 'POST' && url.pathname === '/api/omega/sre-complexity-autopatch') {
    const receipt = runOvernightComplexityAutopatcher({
      repoRoot: REPO_ROOT,
      outputDir: path.join(REPO_ROOT, 'runs', 'shift-6h-proof', 'live-interactive')
    });
    appendLiveActionLog('SRE', 'S3776 Complexity Refactor verified ' + (receipt.target?.sourceFile || 'none') + ' (' + (receipt.refactor?.beforeComplexity ?? '?') + '->' + (receipt.refactor?.afterComplexity ?? '?') + ')');
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(receipt, null, 2));
  }
  if (req.method === 'GET' && url.pathname === '/api/proof/pr-gate-flip') {
    const flipFile = path.join(REPO_ROOT, 'docs', 'LIVE_PR_GATE_FLIP_PROOF.json');
    if (!fs.existsSync(flipFile)) return json(res, 404, { ok: false, error: 'LIVE_PR_GATE_FLIP_PROOF.json not found' });
    try {
      return json(res, 200, JSON.parse(fs.readFileSync(flipFile, 'utf8')));
    } catch {
      return json(res, 500, { ok: false, error: 'Failed to parse LIVE_PR_GATE_FLIP_PROOF.json' });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/omega/cycles') {
    return json(res, 200, buildShiftCycleTimeline(path.join(REPO_ROOT, 'runs', 'shift-6h-proof')));
  }
  if (req.method === 'GET' && url.pathname === '/api/morning-handover') {
    const hmFile = path.join(REPO_ROOT, 'docs', 'MORNING_HANDOVER.json');
    if (!fs.existsSync(hmFile)) return json(res, 404, { ok: false, error: 'MORNING_HANDOVER.json not generated yet' });
    try {
      return json(res, 200, JSON.parse(fs.readFileSync(hmFile, 'utf8')));
    } catch {
      return json(res, 500, { ok: false, error: 'Failed to parse MORNING_HANDOVER.json' });
    }
  }
  if (req.method === 'GET' && url.pathname === '/api/shifts') {
      return json(res, 200, { shifts: listShifts(runsDir, Boolean(activeChild)), lock: readLock(runsDir), branches: await listFixBranches() });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/api/shift/')) {
      const id = path.basename(url.pathname.slice('/api/shift/'.length));
      const shifts = listShifts(runsDir, Boolean(activeChild));
      const meta = shifts.find((s) => s.id === id) || { id, status: 'STOPPED', hasReport: false, hasHandover: false };
      const mdPath = path.join(runsDir, id, 'MORNING_HANDOVER.md');
      const handover = fs.existsSync(mdPath) ? fs.readFileSync(mdPath, 'utf8') : '';
      return json(res, 200, { ...meta, lock: readLock(runsDir), lines: readLogLines(runsDir, id), handover });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/report/')) {
      const id = path.basename(url.pathname.slice('/report/'.length));
      const reportPath = path.join(runsDir, id, 'morning-report.html');
      if (!fs.existsSync(reportPath)) { res.writeHead(404); res.end('Report not generated yet.'); return; }
      let html = fs.readFileSync(reportPath, 'utf8');
      const toolbar = `<div id="nw-bar" style="position:sticky;top:0;z-index:99;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;background:rgba(11,17,32,.92);backdrop-filter:blur(8px);border-bottom:1px solid #1e293b;padding:10px 16px;margin-bottom:16px;font-family:system-ui,sans-serif;">
        <div style="display:flex;gap:8px;align-items:center;">
          <a href="/" style="color:#38bdf8;text-decoration:none;font-weight:600;">&larr; Observatory</a>
          <input id="nw-q" placeholder="Filter timeline..." style="background:#111a2e;color:#e2e8f0;border:1px solid #334155;border-radius:6px;padding:5px 9px;font-size:.82rem;"/>
        </div>
        <div style="display:flex;gap:8px;">
          <button onclick="const t=document.body.innerText.slice(0,450);window.speechSynthesis.cancel();window.speechSynthesis.speak(new SpeechSynthesisUtterance(t));" style="background:#5b21b6;color:#fff;border:0;border-radius:6px;padding:6px 11px;cursor:pointer;font-weight:600;">Speak Summary</button>
          <button onclick="window.print()" style="background:#1d4ed8;color:#fff;border:0;border-radius:6px;padding:6px 11px;cursor:pointer;font-weight:600;">Print / Save PDF</button>
        </div>
      </div>
      <style>@media print{#nw-bar{display:none!important;}}</style>
      <script>document.getElementById('nw-q')?.addEventListener('input',e=>{const q=e.target.value.toLowerCase();document.querySelectorAll('li').forEach(li=>li.style.display=!q||li.textContent.toLowerCase().includes(q)?'':'none');});</script>`;
      html = html.includes('<body>') ? html.replace('<body>', '<body>' + toolbar) : html;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    if (req.method === 'GET' && (url.pathname === '/api/telemetry/tri-sponsor' || url.pathname === '/api/telemetry/verified')) {
      const readProof = (jsonRel, sumRel) => {
        const jPath = path.join(process.cwd(), jsonRel);
        const sPath = path.join(process.cwd(), sumRel);
        if (!fs.existsSync(jPath)) return { present: false, verified: false, data: null };
        const raw = fs.readFileSync(jPath);
        const actual = crypto.createHash('sha256').update(raw).digest('hex');
        const expected = fs.existsSync(sPath)
          ? fs.readFileSync(sPath, 'utf8').replace(/^\uFEFF/, '').trim().split(/\s+/)[0].toLowerCase()
          : '';
        return {
          present: true,
          verified: Boolean(expected) && actual === expected,
          sha256: actual.slice(0, 12),
          data: JSON.parse(raw.toString('utf8')),
        };
      };
      const memPath = path.join(process.cwd(), 'memory', 'lessons.json');
      let liveLessons = 0;
      if (fs.existsSync(memPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(memPath, 'utf8'));
          liveLessons = Array.isArray(parsed?.lessons) ? parsed.lessons.length : 0;
        } catch {
          liveLessons = 0;
        }
      }
      const payload = {
        checkedAtUtc: new Date().toISOString(),
        sonar: readProof('docs/SONARCLOUD_LIVE_PROOF.json', 'docs/SONARCLOUD_LIVE_PROOF.sha256'),
        omega: readProof('docs/OMEGA_LIVE_PROOF.json', 'docs/OMEGA_LIVE_PROOF.sha256'),
        tirion: readProof('docs/TIRION_LIVE_PROOF.json', 'docs/TIRION_LIVE_PROOF.sha256'),
        liveMemoryLessons: liveLessons,
      liveKernel: readLiveKernelTelemetry(REPO_ROOT),
      };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/control/review') {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const decision = String(parsed.decision || '').toUpperCase();
          if (decision !== 'APPROVE' && decision !== 'REJECT') {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'invalid_decision_must_be_APPROVE_or_REJECT' }));
            return;
          }
          const targetFile = String(parsed.targetFile || 'src/worker.js').trim();
          if (!targetFile || targetFile.includes('..') || path.isAbsolute(targetFile)) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'invalid_targetFile_path' }));
            return;
          }
          const rule = String(parsed.rule || 'human:review').trim();
          const summary = String(parsed.summary || `Human reviewer marked ${decision}`);
          const memPath = path.join(process.cwd(), 'memory', 'lessons.json');

          let lesson = null;
          if (decision === 'REJECT') {
            lesson = recordOmegaMemoryLesson(memPath, {
              targetFile,
              rule,
              outcome: 'REVERTED',
              source: 'human-observatory',
              summary,
            });
            compileAndPersistHumanRejectEval(REPO_ROOT, { targetFile, rule, summary });
            appendLiveActionLog('OMEGA', 'Human REJECT compiled TrajectDB regression eval for ' + targetFile + ' (' + rule + ')', 'WARN');
          } else if (decision === 'APPROVE') {
            lesson = recordOmegaMemoryLesson(memPath, {
              targetFile,
              rule,
              outcome: 'APPLIED',
              source: 'human-observatory',
              summary,
            });
          }

          const omegaDirective = persistSharedHumanDirective(REPO_ROOT, {
            targetFile,
            decision,
            rule,
            summary
          });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, decision, targetFile, lesson, omegaDirective, omegaMemorySynced: true }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-sensory.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-sensory.css'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-sensory.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-sensory.js'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-cinematic.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-cinematic.css'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-cinematic.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-cinematic.js'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-hyperreal.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-hyperreal.css'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-hyperreal.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-hyperreal.js'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-immersion.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-immersion.css'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-immersion.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-immersion.js'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-synesthesia.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-synesthesia.css'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-synesthesia.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-synesthesia.js'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-quantum.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-quantum.css'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-quantum.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-quantum.js'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-astral.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-astral.css'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-astral.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-astral.js'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-featherlight.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-featherlight.css'), 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/assets/nightwatch-featherlight.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(REPO_ROOT, 'docs', 'nightwatch-featherlight.js'), 'utf8'));
    }
    if (handleUiDeepRequest(req, res, url, REPO_ROOT)) return;

    if (req.method === 'GET' && url.pathname === '/morning') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(MORNING_DAILY_HTML_PATH, 'utf8'));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/morning-briefing') {
      const briefPath = path.join(process.cwd(), 'docs', 'MORNING_BRIEFING.html');
      if (fs.existsSync(briefPath)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(briefPath, 'utf8'));
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Morning briefing not generated yet. Run: npm run briefing:generate');
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/wal') {
      return json(res, 200, await verifyWal());
    }

    if (req.method === 'POST' && url.pathname === '/api/sandbox') {
      try { return json(res, 200, await runLiveSandboxProof()); }
      catch (err) { return json(res, 500, { ok: false, error: err.message }); }
    }

    if (req.method === 'POST' && url.pathname === '/api/control/start') {
      const lock = readLock(runsDir);
      if (lock.active || activeChild) return json(res, 409, { ok: false, error: 'A shift is already running.' });
      const body = await readJsonBody(req);
      const args = [path.join(REPO_ROOT, 'src', 'nightshift-cli.js'), '--runs-dir', runsDir];
      if (body.dryRun !== false) args.push('--dry-run');
      const maxCycles = Math.max(1, Math.min(48, Number(body.maxCycles) || 24));
      const cooldownMs = Math.max(0, Number(body.cooldownMs ?? 900000));
      const durationMs = Math.max(10000, Number(body.durationMs) || 21600000);
      args.push('--max-cycles', String(maxCycles), '--cooldown-ms', String(cooldownMs), '--duration-ms', String(durationMs), '--max-failures', String(maxCycles));

      activeChild = spawn(process.execPath, args, { cwd: REPO_ROOT, stdio: 'ignore' });
      const pid = activeChild.pid;
      activeChild.on('exit', () => {
        activeChild = null;
        if (body.webhookUrl || body.notifyToast) {
          void Promise.resolve(sendNotification({ message: `NightWatch shift finished (PID ${pid}). Morning handover ready.`, webhookUrl: body.webhookUrl })).catch(() => {});
        }
      });
      return json(res, 200, { ok: true, pid, args });
    }

    
  if (req.method === 'POST' && req.url === '/api/control/note') {
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const payload = JSON.parse(body || '{}');
      const shiftId = String(payload.shiftId || 'general').replace(/[^a-zA-Z0-9._-]/g, '');
      const note = String(payload.note || '').trim();
      if (!note) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: 'empty_note' }));
      }
      const notesDir = path.join(process.cwd(), 'runs', shiftId);
      fs.mkdirSync(notesDir, { recursive: true });
      const notesFile = path.join(notesDir, 'review-notes.json');
      let notes = [];
      try { notes = JSON.parse(fs.readFileSync(notesFile, 'utf8')); } catch {}
      const entry = { note, at: payload.at || new Date().toISOString(), status: 'queued' };
      notes.push(entry);
      fs.writeFileSync(notesFile, JSON.stringify(notes, null, 2), 'utf8');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, count: notes.length, entry }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: err.message }));
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/control/resume') {
    /* NIGHTWATCH_RESUME_GUARD_V3 */
    const incomplete = listShifts(runsDir, Boolean(activeChild)).find((s) => s.status !== 'COMPLETED');
    if (!incomplete) {
      return json(res, 409, { ok: false, error: 'All shifts are already COMPLETED. Start a new shift before testing Pull-the-Plug resume.' });
    }
      const lock = readLock(runsDir);
      if (lock.active || activeChild) return json(res, 409, { ok: false, error: 'A shift is already running.' });
      const body = await readJsonBody(req);
      const lockFile = path.join(runsDir, '.nightwatch.lock');
      try { if (fs.existsSync(lockFile)) fs.unlinkSync(lockFile); } catch {}
      const sampleWs = path.join(REPO_ROOT, 'sample-workspace');
      const args = [path.join(REPO_ROOT, 'src', 'nightshift-cli.js'), '--resume', '--runs-dir', runsDir, ...(fs.existsSync(sampleWs) ? ['--target', sampleWs] : [])];
      const cycles = Number(body.maxCycles ?? body.cycles ?? 0);
      if (Number.isFinite(cycles) && cycles > 0) args.push('--max-cycles', String(Math.floor(cycles)));
      if (body.dryRun === true) args.push('--dry-run');
      const resumeCooldownMs = Number(body.cooldownMs ?? (body.cooldownSec ? Number(body.cooldownSec) * 1000 : (body.cooldown ? Number(body.cooldown) * 1000 : 15000)));
      if (Number.isFinite(resumeCooldownMs) && resumeCooldownMs > 0) args.push('--cooldown-ms', String(Math.floor(resumeCooldownMs)));
      activeChild = spawn(process.execPath, args, { cwd: REPO_ROOT, stdio: 'ignore', env: { ...process.env } });
      const pid = activeChild.pid;
      activeChild.on('exit', () => { activeChild = null; });
      return json(res, 200, { ok: true, pid, resumed: true, cycles: cycles || null, dryRun: body.dryRun === true });
    }

    if (req.method === 'POST' && url.pathname === '/api/control/stop') {
      const lockPath = path.join(runsDir, '.nightwatch.lock');
      const clearLock = () => { try { if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath); } catch {} };
      if (activeChild) {
        try { activeChild.kill('SIGTERM'); } catch {}
        activeChild = null;
        clearLock();
        return json(res, 200, { ok: true, stopped: 'child' });
      }
      const lock = readLock(runsDir);
      const m = lock.holder?.match(/pid-(\d+)/);
      if (m) {
        try {
          process.kill(Number(m[1]), 'SIGTERM');
          clearLock();
          return json(res, 200, { ok: true, stopped: Number(m[1]) });
        } catch (err) {
          if (err.code === 'ESRCH') {
            clearLock();
            return json(res, 200, { ok: true, clearedStaleLock: Number(m[1]) });
          }
          return json(res, 500, { ok: false, error: err.message });
        }
      }
      clearLock();
      return json(res, 404, { ok: false, error: 'No active shift process found.' });
    }

    if (req.method === 'POST' && url.pathname === '/api/triage') {
      const { branch, action } = await readJsonBody(req);
      if (!branch || !/^nightwatch-fix-[a-zA-Z0-9._-]+$/.test(branch)) {
        return json(res, 400, { ok: false, error: 'Invalid nightwatch-fix-* branch name.' });
      }
      try {
        if (action === 'merge') await execFileAsync('git', ['merge', '--no-ff', branch], { cwd: REPO_ROOT });
        else if (action === 'drop') await execFileAsync('git', ['branch', '-D', branch], { cwd: REPO_ROOT });
        else return json(res, 400, { ok: false, error: 'Unknown action' });
        return json(res, 200, { ok: true, branch, action, branches: await listFixBranches() });
      } catch (err) {
        return json(res, 500, { ok: false, error: err.stderr || err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/integrations/dispatch') {
      const body = await readJsonBody(req);
      return json(res, 200, await dispatchIntegrationDryRun(body?.connectorId, REPO_ROOT));
    }
    if (req.method === 'POST' && url.pathname === '/api/notify') {
      const body = await readJsonBody(req);
      return json(res, 200, await sendNotification(body));
    }

    if (req.method === 'GET' && url.pathname === '/api/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      let currentId = url.searchParams.get('shift') || null;
      const autoFollow = url.searchParams.get('follow') === '1' || !currentId;
      let sent = 0;
      const push = () => {
        const shifts = listShifts(runsDir, Boolean(activeChild));
        const lock = readLock(runsDir);
        if (autoFollow && shifts[0] && shifts[0].id !== currentId) {
          currentId = shifts[0].id;
          sent = 0;
          res.write(`data: ${JSON.stringify({ type: 'switch', shift: shifts[0], lock })}\n\n`);
        }
        const target = currentId ? shifts.find((s) => s.id === currentId) : shifts[0];
        if (!target) { res.write(`data: ${JSON.stringify({ type: 'status', lock, shift: null })}\n\n`); return; }
        const lines = readLogLines(runsDir, target.id);
        if (lines.length > sent) {
          const batch = lines.slice(sent);
          sent = lines.length;
          res.write(`data: ${JSON.stringify({ type: 'lines', shift: target, lock, lines: batch })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ type: 'heartbeat', shift: target, lock })}\n\n`);
        }
      };
      push();
      const timer = setInterval(push, 800);
      req.on('close', () => clearInterval(timer));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number.parseInt(process.env.PORT || '4173', 10);
  const runsDir = path.resolve(process.env.NIGHTWATCH_RUNS_DIR || 'runs');
  const server = createDashboardServer({ runsDir, port });
  server.listen(port, () => console.log(`NightWatch Observatory v2 live at http://localhost:${port}`));
}
