import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function normalizeAlertMessage(raw) {
  return String(raw || 'event')
    .toLowerCase()
    .replaceAll(/\b[0-9a-f]{8,}\b/g, '<hex>')
    .replaceAll(/\d{2,}/g, '#')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function classifySeverity(item) {
  const blob = `${item.severity || ''} ${item.level || ''} ${item.status || ''} ${item.event || ''} ${item.message || ''}`.toUpperCase();
  if (blob.includes('CRITICAL') || blob.includes('SIGKILL') || blob.includes('CRASH') || blob.includes('FATAL')) return 'CRITICAL';
  if (blob.includes('ERROR') || blob.includes('FAIL') || blob.includes('ROLLBACK') || blob.includes('BLOCKED')) return 'HIGH';
  if (blob.includes('WARN') || blob.includes('RETRY') || blob.includes('DRIFT') || blob.includes('TIMEOUT')) return 'MEDIUM';
  return 'INFO';
}

function extractMessage(item) {
  return String(item.message || item.reason || item.error || item.event || item.phase || item.status || 'telemetry-tick');
}

function readTelemetryAlerts(repoRoot) {
  const fp = path.join(repoRoot, 'runs', 'shift-6h-proof', 'telemetry.jsonl');
  if (!fs.existsSync(fp)) return [];
  const lines = fs.readFileSync(fp, 'utf8').trim().split('\n').filter(Boolean);
  const out = [];
  for (const ln of lines) {
    try {
      const parsed = JSON.parse(ln);
      out.push({
        source: String(parsed.engine || parsed.phase || parsed.source || 'omega-shift'),
        severity: classifySeverity(parsed),
        message: extractMessage(parsed),
        ts: parsed.ts || parsed.timestamp || null
      });
    } catch {
      out.push({ source: 'raw-log', severity: 'INFO', message: ln.slice(0, 140), ts: null });
    }
  }
  return out;
}

function buildRunbookPatch(incidents) {
  const actionable = incidents.filter((inc) => inc.severity !== 'INFO').slice(0, 5);
  if (actionable.length === 0) {
    return '## Overnight Alert Triage Runbook\n- Status: All overnight telemetry events classified INFO/healthy; no runbook patch required.';
  }
  const lines = ['## Overnight Alert Triage Runbook Patch'];
  for (const inc of actionable) {
    lines.push(`- **[${inc.severity}] ${inc.source}** (x${inc.count}, fp:\`${inc.fingerprint}\`): ${inc.sampleMessage}`);
    lines.push(`  - Action: Verify idempotency guard & add alert suppression window after root-cause patch.`);
  }
  return lines.join('\n');
}

function summarizeSeverities(incidents) {
  const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, INFO: 0 };
  for (const inc of incidents) {
    counts[inc.severity] = (counts[inc.severity] || 0) + inc.count;
  }
  return counts;
}

export function triageOvernightAlerts(repoRoot, customAlerts = null) {
  const rawList = Array.isArray(customAlerts) && customAlerts.length > 0
    ? customAlerts.map((a) => ({
        source: String(a.source || 'external-alert').slice(0, 48),
        severity: classifySeverity(a),
        message: extractMessage(a),
        ts: a.ts || null
      }))
    : readTelemetryAlerts(repoRoot);

  const buckets = new Map();
  for (const alert of rawList) {
    const norm = normalizeAlertMessage(alert.message);
    const key = `${alert.source}|${alert.severity}|${norm}`;
    const fp = crypto.createHash('sha256').update(key).digest('hex').slice(0, 14);
    const existing = buckets.get(fp);
    if (existing) {
      existing.count += 1;
    } else {
      buckets.set(fp, {
        fingerprint: fp,
        source: alert.source,
        severity: alert.severity,
        normalized: norm,
        sampleMessage: alert.message.slice(0, 140),
        count: 1
      });
    }
  }

  const incidents = [...buckets.values()].sort((a, b) => b.count - a.count);
  const rawCount = rawList.length;
  const uniqueCount = incidents.length;
  const noiseReductionPct = rawCount > 0 ? Math.round(((rawCount - uniqueCount) / rawCount) * 100) : 0;

  return {
    ok: true,
    rawCount,
    uniqueCount,
    noiseReductionPct,
    severityCounts: summarizeSeverities(incidents),
    incidents: incidents.slice(0, 15),
    runbookPatch: buildRunbookPatch(incidents),
    tirionBrief: `Collapsed ${rawCount} overnight event(s) into ${uniqueCount} unique incident cluster(s) (${noiseReductionPct}% noise reduction).`
  };
}