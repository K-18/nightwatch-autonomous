import fs from 'node:fs';
import path from 'node:path';
import { verifyPromotionLedgerFile } from './omega-promotion-ledger.js';

export const SHIFT_TIMELINE_SCHEMA_VERSION = 'nightwatch-cycle-timeline-v1';

function readJsonSafe(filePath, fallback = null) {
  if (!filePath || !fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function readJsonlSafe(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      rows.push(JSON.parse(trimmed));
    } catch {
      // Ignore partial crash tail lines during live read
    }
  }
  return rows;
}

export function extractRestartMarkers(logPath) {
  const restartEvents = [];
  const skippedCycles = new Set();
  if (!logPath || !fs.existsSync(logPath)) {
    return { restartEvents, skippedCycles };
  }
  const lines = fs.readFileSync(logPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    if (line.includes('[RESUME]')) {
      const ts = line.slice(0, 24);
      const skippedMatch = /skipped=(\d+)\/(\d+)/.exec(line);
      const restartMatch = /restarts=(\d+)/.exec(line);
      restartEvents.push({
        timestamp: ts,
        restartNumber: restartMatch ? Number(restartMatch[1]) : restartEvents.length + 1,
        resumedAfterCycle: skippedMatch ? Number(skippedMatch[1]) : 0,
        raw: line.slice(0, 220)
      });
    } else if (line.includes('SKIPPED_BY_OMEGA_DURABLE_STORE')) {
      const cycMatch = /\[CYCLE (\d+)\/\d+\]/.exec(line);
      if (cycMatch) skippedCycles.add(Number(cycMatch[1]));
    }
  }
  return { restartEvents, skippedCycles };
}

function indexPromotionByCycle(ledgerRows) {
  const byCycle = new Map();
  for (const row of ledgerRows) {
    const inner = row?.decision && typeof row.decision === 'object' ? row.decision : row;
    const subj = String(inner?.subject?.id || inner?.subjectId || '');
    const m = /cycle-(\d+)/i.exec(subj);
    if (!m) continue;
    const cycleNum = Number(m[1]);
    byCycle.set(cycleNum, {
      entryId: inner?.id || row?.id || null,
      decision: inner?.decision || 'unknown',
      hash: String(row?.hash || row?.entryHash || '').slice(0, 16),
      rollbackRef: inner?.rollbackRef || null
    });
  }
  return byCycle;
}

function summarizeCycleRow(rec, promoByCycle, restartAfterSet, skippedCycles) {
  const cycleNum = Number(rec.cycle || 0);
  const promoEntry = promoByCycle.get(cycleNum) || null;
  const activeMs = Number(rec.activeWorkMs || 0);
  const watchMs = Number(rec.watchWaitMs || 0);
  return {
    cycle: cycleNum,
    timestamp: rec.timestamp || '',
    ok: Boolean(rec.ok),
    anomalies: Array.isArray(rec.anomalies) ? rec.anomalies : [],
    activeWorkMs: activeMs,
    watchWaitMs: watchMs,
    sonarGate: rec.sonarLive?.gate || 'UNKNOWN',
    openIssues: Number(rec.sonarLive?.openIssues ?? -1),
    hotspotTopFile: rec.hotspotRadar?.topFile || 'none',
    breakerState: rec.circuitBreaker?.state || 'CLOSED',
    rssMb: Number(rec.runtimeHealth?.rssMb || 0),
    resumedMidCycle: Boolean(rec.omega?.resumedMidCycle),
    pullThePlugBoundary: restartAfterSet.has(cycleNum - 1),
    skippedOnLaterResume: skippedCycles.has(cycleNum),
    promotionDecision: promoEntry?.decision || rec.omegaPromotion?.decision || 'pending',
    promotionEntryId: promoEntry?.entryId || null,
    promotionHash: promoEntry?.hash || '',
    rollbackRef: promoEntry?.rollbackRef || null,
    pcaeChainHeadHash: String(rec.omegaTraject?.pcaeChainHeadHash || '').slice(0, 16),
    evidenceState: rec.omegaEvidenceProof?.integrityState || 'pending',
    entryHash: String(rec.entryHash || '').slice(0, 16)
  };
}

export function buildShiftCycleTimeline(shiftDir) {
  const resolvedDir = path.resolve(shiftDir || path.join('runs', 'shift-6h-proof'));
  const ckpt = readJsonSafe(path.join(resolvedDir, 'checkpoint.json'), {});
  const telemetry = readJsonlSafe(path.join(resolvedDir, 'telemetry.jsonl'));
  const ledgerRows = readJsonlSafe(path.join(resolvedDir, 'omega-promotion-ledger.jsonl'));
  const { restartEvents, skippedCycles } = extractRestartMarkers(path.join(resolvedDir, 'shift.log'));
  const promoByCycle = indexPromotionByCycle(ledgerRows);
  const restartAfterSet = new Set(restartEvents.map((ev) => ev.resumedAfterCycle).filter((n) => n > 0));

  const cycles = telemetry.map((rec) => summarizeCycleRow(rec, promoByCycle, restartAfterSet, skippedCycles));
  const totalActiveMs = cycles.reduce((acc, c) => acc + c.activeWorkMs, 0);
  const totalWatchMs = cycles.reduce((acc, c) => acc + c.watchWaitMs, 0);

  const ledgerPath = path.join(resolvedDir, 'omega-promotion-ledger.jsonl');
  const promoAudit = verifyPromotionLedgerFile(ledgerPath, {
    expectedAnchor: ckpt?.promotionAnchor || null,
    expectedMinEntries: ckpt?.promotionAnchor ? Number(ckpt.promotionAnchor.entries || 0) : 0
  });

  return {
    ok: true,
    schemaVersion: SHIFT_TIMELINE_SCHEMA_VERSION,
    shiftSummary: {
      shiftId: ckpt?.shiftId || 'none',
      durableRunId: ckpt?.omegaDurableRunId || 'none',
      status: ckpt?.status || (cycles.length > 0 ? 'RECORDED' : 'IDLE'),
      completedCycles: cycles.length,
      totalCycles: Number(ckpt?.totalCycles || cycles.length),
      passedCycles: cycles.filter((c) => c.ok).length,
      restarts: Number(ckpt?.restarts ?? restartEvents.length),
      resumedFromCycle: Number(ckpt?.resumedFromCycle || 0),
      totalActiveMs,
      totalWatchMs,
      merkleRoot: String(ckpt?.merkleSeal?.root || '').slice(0, 16),
      promotionAnchorValid: Boolean(promoAudit.exists ? promoAudit.anchorValid : true),
      promotionAnchorMode: promoAudit.anchorMode,
      promotionAnchorDigest: String(promoAudit.anchor?.anchorDigest || '').slice(0, 16)
    },
    restartEvents,
    cycles
  };
}
