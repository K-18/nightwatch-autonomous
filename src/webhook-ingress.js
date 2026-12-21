import crypto from 'node:crypto';
import { triageGitHubIssues } from './issue-triage-desk.js';
import { triageOvernightAlerts } from './alert-triage-desk.js';

export function isStrictSecurityMode() {
  return process.env.NODE_ENV === 'production' || process.env.NIGHTWATCH_STRICT_SECURITY === '1';
}

export function verifyGitHubWebhookSignature(rawBody, signatureHeader, secret) {
  if (!secret) {
    if (isStrictSecurityMode()) {
      return { ok: false, mode: 'FAIL_CLOSED_NO_SECRET', reason: 'NIGHTWATCH_WEBHOOK_SECRET required in strict/production mode' };
    }
    return { ok: true, mode: 'LOCAL_DEV_EXPLICIT' };
  }
  const sig = String(signatureHeader || '');
  if (!sig.startsWith('sha256=')) return { ok: false, mode: 'STRICT_HMAC', reason: 'Missing sha256 signature' };
  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const expected = Buffer.from(`sha256=${expectedHex}`, 'utf8');
  const actual = Buffer.from(sig, 'utf8');
  if (expected.length !== actual.length) return { ok: false, mode: 'STRICT_HMAC', reason: 'Signature length mismatch' };
  const ok = crypto.timingSafeEqual(expected, actual);
  return { ok, mode: 'STRICT_HMAC', reason: ok ? 'OK' : 'Signature mismatch' };
}

export function ingestGitHubIssuesWebhook(repoRoot, payload) {
  const issue = payload?.issue || payload;
  const list = Array.isArray(payload?.issues)
    ? payload.issues
    : (issue && (issue.title || issue.body) ? [{ id: issue.number ?? issue.id ?? 1, title: issue.title, body: issue.body }] : []);
  return {
    ok: true,
    source: 'github-webhook',
    ingested: list.length,
    triage: triageGitHubIssues(repoRoot, list)
  };
}

export function ingestAlertsWebhook(repoRoot, payload) {
  const rawAlerts = Array.isArray(payload?.alerts)
    ? payload.alerts.map((a) => ({
        source: a.labels?.alertname || a.source || 'alertmanager',
        severity: (a.labels?.severity || a.severity || 'HIGH').toUpperCase(),
        message: a.annotations?.summary || a.annotations?.description || a.message || 'alert-fired',
        ts: a.startsAt || a.ts || null
      }))
    : [];
  return {
    ok: true,
    source: 'alertmanager-webhook',
    ingested: rawAlerts.length,
    triage: triageOvernightAlerts(repoRoot, rawAlerts)
  };
}