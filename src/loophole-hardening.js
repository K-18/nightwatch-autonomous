import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyDeterministicNormalizeFix, verifySurgicalDiff } from './live-demo-patch.js';

export function sha256Text(input = '') {
  return createHash('sha256').update(String(input), 'utf8').digest('hex');
}

export function applyPatchWithRollback(filePath, { maxChangedLines = 10, verifyFn = null } = {}) {
  if (!existsSync(filePath)) {
    return { ok: false, rolledBack: false, reason: 'file_missing', beforeText: '', afterText: '' };
  }

  const originalText = readFileSync(filePath, 'utf8');
  const patchRes = applyDeterministicNormalizeFix(filePath);

  if (!patchRes.applied) {
    return {
      ok: false,
      rolledBack: false,
      reason: patchRes.reason || 'no_applicable_rule',
      beforeText: originalText,
      afterText: originalText,
      digest: sha256Text(originalText)
    };
  }

  const updatedText = readFileSync(filePath, 'utf8');
  const diff = verifySurgicalDiff(originalText, updatedText, { maxChangedLines });
  const customOk = typeof verifyFn === 'function' ? Boolean(verifyFn(updatedText, originalText)) : true;

  if (!diff.surgical || !customOk) {
    writeFileSync(filePath, originalText, 'utf8');
    return {
      ok: false,
      rolledBack: true,
      reason: !diff.surgical ? 'diff_budget_exceeded' : 'verification_failed',
      beforeText: originalText,
      afterText: originalText,
      digest: sha256Text(originalText)
    };
  }

  return {
    ok: true,
    rolledBack: false,
    ruleApplied: patchRes.ruleApplied,
    changedLines: diff.changedLines,
    beforeText: originalText,
    afterText: updatedText,
    digest: sha256Text(`${originalText}\n---\n${updatedText}`)
  };
}

export function acquireShiftLock(stateDir, ownerId = `pid-${process.pid}`) {
  mkdirSync(stateDir, { recursive: true });
  const lockPath = join(stateDir, '.nightwatch.lock');

  if (existsSync(lockPath)) {
    try {
      const existing = JSON.parse(readFileSync(lockPath, 'utf8'));
      if (existing?.owner && existing.owner !== ownerId) {
        return { acquired: false, lockPath, holder: existing.owner };
      }
    } catch {
      // Stale or malformed lockfile can be reclaimed
    }
  }

  writeFileSync(
    lockPath,
    JSON.stringify({ owner: ownerId, pid: process.pid, acquiredAt: new Date().toISOString() }, null, 2),
    'utf8'
  );

  return {
    acquired: true,
    lockPath,
    release: () => {
      if (existsSync(lockPath)) {
        unlinkSync(lockPath);
      }
    }
  };
}
