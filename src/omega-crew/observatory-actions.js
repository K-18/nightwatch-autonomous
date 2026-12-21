import fs from 'node:fs';
import path from 'node:path';
import { verifyShiftEvidenceBundle } from './merkle-proof.js';
import { computePromotionLedgerAnchor } from './omega-promotion-ledger.js';
import { verifyTelemetryChain } from './state-authority.js';
import { runTirionSecretsGate } from './tirion-native-gates.js';
import { loadRepoPolicy } from './repo-policy.js';
import { runAndPersistOmegaEvalReplay } from './omega-eval-replay.js';

const MAX_LIVE_EVENTS = 120;
const liveEventBuffer = [];

export function appendLiveActionLog(engine, message, level = 'INFO') {
  const entry = {
    ts: new Date().toISOString(),
    engine: String(engine || 'SYSTEM').toUpperCase(),
    level: String(level || 'INFO').toUpperCase(),
    message: String(message || '')
  };
  liveEventBuffer.push(entry);
  if (liveEventBuffer.length > MAX_LIVE_EVENTS) {
    liveEventBuffer.splice(0, liveEventBuffer.length - MAX_LIVE_EVENTS);
  }
  return entry;
}

function classifyLogLine(line) {
  const upper = String(line || '').toUpperCase();
  if (upper.includes('TIRION') || upper.includes('SECRETS')) return 'TIRION';
  if (upper.includes('SONAR')) return 'SONAR';
  if (upper.includes('SRE_') || upper.includes('AUTOPATCH') || upper.includes('COMPLEXITY')) return 'SRE';
  if (upper.includes('OMEGA') || upper.includes('PROMOTION') || upper.includes('TRAJECT') || upper.includes('CYCLE')) return 'OMEGA';
  return 'SYSTEM';
}

export function readRealProgramLogs(repoRoot = process.cwd(), { limit = 160, filter = 'ALL', query = '' } = {}) {
  const shiftLogPath = path.join(path.resolve(repoRoot), 'runs', 'shift-6h-proof', 'shift.log');
  const rawShiftLines = fs.existsSync(shiftLogPath)
    ? fs.readFileSync(shiftLogPath, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0)
    : [];

  const fileEntries = rawShiftLines.slice(-Math.max(40, Number(limit) || 160)).map((line, idx) => ({
    source: 'shift.log',
    index: idx + 1,
    engine: classifyLogLine(line),
    level: /FAIL|ERROR|BLOCK|ANOMALY/i.test(line) ? 'WARN' : 'INFO',
    text: line
  }));

  const liveEntries = liveEventBuffer.map((ev, idx) => ({
    source: 'live-action',
    index: idx + 1,
    engine: ev.engine,
    level: ev.level,
    text: `[${ev.ts}] [${ev.engine}] ${ev.message}`
  }));

  const combined = [...fileEntries, ...liveEntries];
  const normFilter = String(filter || 'ALL').toUpperCase();
  const normQuery = String(query || '').trim().toLowerCase();

  const filtered = combined.filter((item) => {
    const matchFilter = normFilter === 'ALL'
      || (normFilter === 'LIVE' && item.source === 'live-action')
      || item.engine === normFilter;
    if (!matchFilter) return false;
    return !normQuery || item.text.toLowerCase().includes(normQuery);
  });

  return {
    ok: true,
    logPath: 'runs/shift-6h-proof/shift.log',
    totalShiftLogLines: rawShiftLines.length,
    liveActionCount: liveEntries.length,
    returnedCount: filtered.length,
    entries: filtered.slice(-Math.max(20, Number(limit) || 160))
  };
}

function verifyPromotionAnchorLive(shiftDir, ckpt) {
  const ledgerPath = path.join(shiftDir, 'omega-promotion-ledger.jsonl');
  const computed = computePromotionLedgerAnchor(ledgerPath);
  if (!computed?.entries || !computed?.anchorDigest) {
    return { ok: false, entries: 0, mode: 'MISSING', reason: 'promotion_ledger_missing_or_empty' };
  }
  const savedDigest = ckpt?.promotionLedgerAnchor?.anchorDigest || ckpt?.promotionAnchorDigest || '';
  const savedEntries = ckpt?.promotionLedgerAnchor?.entries ?? ckpt?.promotionAnchorEntries ?? null;
  if (savedDigest && savedDigest !== computed.anchorDigest) {
    return { ok: false, entries: computed.entries, mode: 'MISMATCH', reason: 'anchor_digest_mismatch' };
  }
  if (savedEntries !== null && Number(savedEntries) !== Number(computed.entries)) {
    return { ok: false, entries: computed.entries, mode: 'MISMATCH', reason: 'anchor_entry_count_mismatch' };
  }
  return {
    ok: true,
    entries: computed.entries,
    mode: savedDigest ? 'CRYPTOGRAPHICALLY_ANCHORED' : 'CHAIN_COMPUTED',
    anchorDigest: computed.anchorDigest
  };
}

export async function runLiveSixChainVerification(repoRoot = process.cwd()) {
  const started = Date.now();
  const root = path.resolve(repoRoot);
  const shiftDir = path.join(root, 'runs', 'shift-6h-proof');

  const merkleRaw = fs.existsSync(path.join(shiftDir, 'merkle-seal.json'))
    ? JSON.parse(fs.readFileSync(path.join(shiftDir, 'merkle-seal.json'), 'utf8'))
    : null;
  const merkleRes = verifyShiftEvidenceBundle(merkleRaw);

  const chainRes = verifyTelemetryChain(path.join(shiftDir, 'telemetry.jsonl'));
  const chainDetail = chainRes.ok
    ? `${chainRes.count ?? 0} SHA-256 links verified | head=${String(chainRes.headHash || '').slice(0, 14)}`
    : `${chainRes.status || 'INVALID'} (brokenAt=${chainRes.brokenAt ?? 'n/a'})`;

  const ckpt = fs.existsSync(path.join(shiftDir, 'checkpoint.json'))
    ? JSON.parse(fs.readFileSync(path.join(shiftDir, 'checkpoint.json'), 'utf8'))
    : {};
  const anchorRes = verifyPromotionAnchorLive(shiftDir, ckpt);

  const secretsRes = runTirionSecretsGate(root);
  const policyRes = loadRepoPolicy(root);
  const evalRes = await runAndPersistOmegaEvalReplay({
    repoRoot: root,
    outputDir: path.join(shiftDir, 'live-interactive')
  });

  const checks = [
    {
      id: 'merkle-bundle',
      label: 'Domain-Separated Merkle Bundle',
      ok: Boolean(merkleRes.ok),
      detail: merkleRes.ok
        ? `${merkleRes.leafCount} leaves verified | root=${String(merkleRes.root || '').slice(0, 14)}`
        : String(merkleRes.reason || 'merkle_failed')
    },
    {
      id: 'telemetry-chain',
      label: 'SHA-256 Shift Telemetry Chain',
      ok: Boolean(chainRes.ok),
      detail: chainDetail
    },
    {
      id: 'promotion-anchor',
      label: 'Omega PromotionLedger Length-Anchor',
      ok: Boolean(anchorRes.ok),
      detail: anchorRes.ok
        ? `${anchorRes.entries} entries anchored (${anchorRes.mode}, ${String(anchorRes.anchorDigest || '').slice(0, 12)})`
        : String(anchorRes.reason || 'anchor_failed')
    },
    {
      id: 'tirion-secrets',
      label: 'Native Tirion Secrets Scan',
      ok: Boolean(secretsRes.ok),
      detail: `${secretsRes.outcome} (${secretsRes.findingsCount} findings, ${secretsRes.durationMs}ms)`
    },
    {
      id: 'policy-contract',
      label: 'Team Policy Contract (.nightwatch.json)',
      ok: Boolean(policyRes.loadedFromFile),
      detail: `${policyRes.protectedPaths.length} protected paths | maxDiff=${policyRes.guardrails.maxDiffLines}`
    },
    {
      id: 'omega-eval-replay',
      label: 'Closed-Loop Omega TrajectDB Eval Replay',
      ok: Boolean(evalRes.ok),
      detail: `${evalRes.passedCases}/${evalRes.totalCases} regression guards passed`
    }
  ];

  const passedCount = checks.filter((c) => c.ok).length;
  const allOk = passedCount === checks.length;
  const durationMs = Date.now() - started;

  appendLiveActionLog(
    'OMEGA',
    `Live 6-Chain Verify completed: ${passedCount}/${checks.length} PASS in ${durationMs}ms (merkle=${merkleRes.leafCount} leaves, secrets=${secretsRes.outcome})`,
    allOk ? 'INFO' : 'WARN'
  );

  return {
    ok: allOk,
    verifiedAt: new Date().toISOString(),
    durationMs,
    passedCount,
    totalChecks: checks.length,
    checks
  };
}