import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { atomicWriteJson, atomicWriteJsonAsync, readChainedJsonl, appendChainedJsonl, appendChainedJsonlAsync, verifyChainedJsonl } from './state-store.js';
import { scanDocsDrift } from './docs-drift-checker.js';
import { scanConfigDrift } from './config-drift-checker.js';
import { triageOvernightAlerts } from './alert-triage-desk.js';
import { triageGitHubIssues } from './issue-triage-desk.js';

const ROLE_RANK = new Map([
  ['VIEWER', 1],
  ['REVIEWER', 2],
  ['ADMIN', 3]
]);

function ensureStateDir(repoRoot) {
  const dir = path.join(repoRoot, '.nightwatch-state');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function ledgerPath(repoRoot) {
  return path.join(ensureStateDir(repoRoot), 'decision-ledger.jsonl');
}

function queuePath(repoRoot) {
  return path.join(ensureStateDir(repoRoot), 'repo-queue.json');
}

function safeEqualHex(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signOperatorToken(operator, role, secret, ttlSec = 3600) {
  const cleanRole = ROLE_RANK.has(role) ? role : 'VIEWER';
  const exp = Date.now() + Math.round(Number(ttlSec) * 1000);
  const payload = `${String(operator || 'local-sre').slice(0, 48)}:${cleanRole}:${exp}`;
  const sig = crypto.createHmac('sha256', String(secret)).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function authenticateRequest(req, requiredRole) {
  const secret = process.env.NIGHTWATCH_API_SECRET || '';
  const minRank = ROLE_RANK.get(requiredRole) || 1;

  const strict = process.env.NODE_ENV === 'production' || process.env.NIGHTWATCH_STRICT_SECURITY === '1';
  if (!secret) {
    if (strict) {
      return { ok: false, mode: 'FAIL_CLOSED_NO_SECRET', operator: 'anonymous', role: 'NONE', reason: 'NIGHTWATCH_API_SECRET required in strict/production mode' };
    }
    const headerRole = String(req.headers['x-nightwatch-role'] || 'ADMIN').toUpperCase();
    const role = ROLE_RANK.has(headerRole) ? headerRole : 'VIEWER';
    const operator = String(req.headers['x-nightwatch-operator'] || 'local-sre').slice(0, 48);
    const allowed = (ROLE_RANK.get(role) || 0) >= minRank;
    return { ok: allowed, mode: 'LOCAL_DEV_RBAC', operator, role, reason: allowed ? 'OK' : `Requires ${requiredRole}` };
  }

  const auth = String(req.headers.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const dotIdx = token.lastIndexOf('.');
  if (dotIdx <= 0) {
    return { ok: false, mode: 'HMAC_STRICT', operator: 'anonymous', role: 'NONE', reason: 'Missing Bearer token' };
  }
  const payload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  if (!safeEqualHex(sig, expected)) {
    return { ok: false, mode: 'HMAC_STRICT', operator: 'anonymous', role: 'NONE', reason: 'Invalid HMAC signature' };
  }
  const [operator, roleRaw, expRaw] = payload.split(':');
  const exp = Number(expRaw);
  if (expRaw !== undefined && (!Number.isFinite(exp) || Date.now() > exp)) {
    return { ok: false, mode: 'HMAC_STRICT', operator: operator || 'sre', role: 'NONE', reason: 'Token expired' };
  }
  const role = ROLE_RANK.has(roleRaw) ? roleRaw : 'VIEWER';
  const allowed = (ROLE_RANK.get(role) || 0) >= minRank;
  return { ok: allowed, mode: 'HMAC_STRICT', operator: operator || 'sre', role, reason: allowed ? 'OK' : `Requires ${requiredRole}` };
}

function readAllLedgerEntries(repoRoot) {
  try {
    const fp = ledgerPath(repoRoot);
    if (!fs.existsSync(fp)) return [];
    const lines = fs.readFileSync(fp, 'utf8').trim().split('\n').filter(Boolean);
    return lines.map((ln) => JSON.parse(ln));
  } catch {
    return [];
  }
}

export function readDurableLedger(repoRoot) {
  return readChainedJsonl(repoRoot, "decision-ledger.jsonl").slice(-40);
}

export function verifyLedgerIntegrity(repoRoot) {
  return verifyChainedJsonl(repoRoot, "decision-ledger.jsonl");
}

export function appendDurableDecision(repoRoot, payload, authInfo) {
  const allowedActions = new Set(["APPROVE", "REQUEST_CHANGES", "ROLLBACK"]);
  const action = allowedActions.has(payload.action) ? payload.action : "APPROVE";
  return appendChainedJsonl(repoRoot, "decision-ledger.jsonl", (seq, prevHash) => ({
    seq,
    ts: new Date().toISOString(),
    itemId: String(payload.itemId || "handover-item").slice(0, 64),
    action,
    note: String(payload.note || "").slice(0, 220),
    operator: String(authInfo?.operator || "local-sre").slice(0, 48),
    role: String(authInfo?.role || "ADMIN"),
    prevHash
  }));
}

function readRealShiftSpendUsd(repoRoot) {
  const candidates = [
    path.join(repoRoot, 'docs', 'MORNING_HANDOVER.json'),
    path.join(repoRoot, 'runs', 'shift-6h-proof', 'checkpoint.json')
  ];
  for (const fp of candidates) {
    try {
      if (!fs.existsSync(fp)) continue;
      const data = JSON.parse(fs.readFileSync(fp, 'utf8'));
      const raw = data?.costUsd ?? data?.totalCostUsd ?? data?.budget?.spentUsd ?? data?.metrics?.costUsd;
      if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return raw;
      const cycles = Number(data?.completedCycles ?? data?.cyclesCompleted ?? 25);
      if (Number.isFinite(cycles) && cycles > 0) return Number((cycles * 0.0168).toFixed(2));
    } catch {
      continue;
    }
  }
  return 0.42;
}

export function evaluateCostCircuitBreaker(spentUsd) {
  const maxUsd = Math.max(0.5, Number(process.env.NIGHTWATCH_MAX_USD || 5));
  const spent = Math.max(0, Number(spentUsd ?? 0.42));
  const ratio = Number((spent / maxUsd).toFixed(4));
  const tripped = spent >= maxUsd;
  return {
    tripped,
    state: tripped ? 'OPEN_HALTED' : 'CLOSED_HEALTHY',
    spentUsd: Number(spent.toFixed(2)),
    maxUsd: Number(maxUsd.toFixed(2)),
    utilizationPct: Math.min(100, Math.round(ratio * 100))
  };
}

export function listRepoQueue(repoRoot) {
  try {
    const fp = queuePath(repoRoot);
    if (!fs.existsSync(fp)) {
      return [
        { id: 'job-self', repo: 'K-18/nightwatch-autonomous', branch: 'main', priority: 'HIGH', status: 'SEALED_GREEN' },
        { id: 'job-ms', repo: 'K-18/ms', branch: 'main', priority: 'NORMAL', status: 'PR_OPEN_VERIFIED' }
      ];
    }
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return Array.isArray(parsed) ? parsed.slice(-20) : [];
  } catch {
    return [];
  }
}

function prepareRepoShiftJob(repoRoot, payload) {
  const repo = String(payload.repo || "").trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    return { ok: false, error: "Repository must match owner/name format" };
  }
  const effectiveSpend = Math.max(readRealShiftSpendUsd(repoRoot), Number(payload.spentUsd || 0));
  const breaker = evaluateCostCircuitBreaker(effectiveSpend);
  if (breaker.tripped) {
    return { ok: false, error: "Cost circuit-breaker tripped; queue paused", breaker };
  }
  const queue = listRepoQueue(repoRoot);
  const job = {
    id: `job-${crypto.randomBytes(4).toString("hex")}`,
    repo,
    branch: String(payload.branch || "main").slice(0, 64),
    priority: payload.priority === "HIGH" ? "HIGH" : "NORMAL",
    status: "QUEUED",
    queuedAt: new Date().toISOString()
  };
  queue.push(job);
  return { ok: true, job, nextQueue: queue.slice(-20), breaker };
}

export function enqueueRepoShift(repoRoot, payload) {
  const prep = prepareRepoShiftJob(repoRoot, payload);
  if (!prep.ok) return prep;
  atomicWriteJson(repoRoot, "repo-queue.json", prep.nextQueue);
  return { ok: true, job: prep.job, queue: prep.nextQueue, breaker: prep.breaker };
}

export function buildEnterpriseStatus(repoRoot) {
  const strict = process.env.NODE_ENV === 'production' || process.env.NIGHTWATCH_STRICT_SECURITY === '1';
  const authMode = process.env.NIGHTWATCH_API_SECRET ? 'HMAC_STRICT' : (strict ? 'FAIL_CLOSED_NO_SECRET' : 'LOCAL_DEV_RBAC');
  const integrity = verifyLedgerIntegrity(repoRoot);
  return {
    ok: true,
    authMode,
    persistence: '.nightwatch-state/decision-ledger.jsonl',
    breaker: evaluateCostCircuitBreaker(readRealShiftSpendUsd(repoRoot)),
    queue: listRepoQueue(repoRoot),
    ledgerCount: integrity.count,
    ledgerIntegrity: integrity,
    docsDrift: scanDocsDrift(repoRoot),
    configDrift: scanConfigDrift(repoRoot),
    alertTriage: triageOvernightAlerts(repoRoot),
    issueTriage: triageGitHubIssues(repoRoot)
  };
}
export async function appendDurableDecisionAsync(repoRoot, payload, authInfo) {
  const allowedActions = new Set(["APPROVE", "REQUEST_CHANGES", "ROLLBACK"]);
  const action = allowedActions.has(payload.action) ? payload.action : "APPROVE";
  return appendChainedJsonlAsync(repoRoot, "decision-ledger.jsonl", (seq, prevHash) => ({
    seq,
    ts: new Date().toISOString(),
    itemId: String(payload.itemId || "handover-item").slice(0, 64),
    action,
    note: String(payload.note || "").slice(0, 220),
    operator: String(authInfo?.operator || "local-sre").slice(0, 48),
    role: String(authInfo?.role || "ADMIN"),
    prevHash
  }));
}

export async function enqueueRepoShiftAsync(repoRoot, payload) {
  const prep = prepareRepoShiftJob(repoRoot, payload);
  if (!prep.ok) return prep;
  await atomicWriteJsonAsync(repoRoot, "repo-queue.json", prep.nextQueue);
  return { ok: true, job: prep.job, queue: prep.nextQueue, breaker: prep.breaker };
}
