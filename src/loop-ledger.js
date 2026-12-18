import crypto from 'node:crypto';

const PASSING_STATES = new Set(['OK', 'WARN', 'LOCAL_GATE_OK']);

export function computeCheckpointDigest(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

export function buildLoopLedger({
  cycle,
  parentCycle = null,
  omegaTargets = [],
  tirionResults = [],
  deferredTargets = [],
  sonarBefore = null,
  sonarAfter = null,
  resumedFromCheckpoint = false,
  fallbackUsed = null
}) {
  const dedupedTargets = [];
  const seen = new Set();
  for (const t of omegaTargets) {
    const file = t.file || t.path || 'unknown';
    const rule = t.rule || 'unknown';
    const key = `${file}::${rule}`;
    if (seen.has(key)) continue;
    seen.add(key);
    dedupedTargets.push({
      file,
      rule,
      priority: t.priority ?? 'normal',
      rationale: t.rationale || 'static+churn triage'
    });
  }

  const applied = tirionResults.filter((r) => r.status === 'APPLIED');
  const reverted = tirionResults.filter((r) => r.status === 'REVERTED');
  const beforeStatus = sonarBefore?.status || 'UNKNOWN';
  const afterStatus = sonarAfter?.status || 'UNKNOWN';
  const failedConditions = Array.isArray(sonarAfter?.failedConditions)
    ? sonarAfter.failedConditions.map((c) => ({
        metricKey: c.metricKey,
        status: c.status,
        actualValue: c.actualValue,
        errorThreshold: c.errorThreshold
      }))
    : [];

  const gateImproved = beforeStatus === 'ERROR' && PASSING_STATES.has(afterStatus);
  const gateRegressed = PASSING_STATES.has(beforeStatus) && afterStatus === 'ERROR';

  const base = {
    cycle,
    parentCycle,
    resumedFromCheckpoint,
    fallbackUsed,
    omegaRawCount: omegaTargets.length,
    omegaDedupedCount: dedupedTargets.length,
    omegaTopTargets: dedupedTargets.slice(0, 5),
    deferredCount: deferredTargets.length,
    tirionApplied: applied.length,
    tirionReverted: reverted.length,
    rollbackReasons: reverted.map((r) => ({
      file: r.file || 'unknown',
      rule: r.rule || 'unknown',
      reason: r.reason || 'gate/syntax rollback'
    })),
    sonarGateBefore: beforeStatus,
    sonarGateAfter: afterStatus,
    failedConditions,
    gateImproved,
    gateRegressed
  };

  return {
    ...base,
    checkpointHash: computeCheckpointDigest(base)
  };
}

export function summarizeShiftLedgers(ledgers = []) {
  return ledgers.reduce(
    (acc, entry) => {
      acc.cycles += 1;
      acc.resumes += entry.resumedFromCheckpoint ? 1 : 0;
      acc.applied += entry.tirionApplied || 0;
      acc.reverted += entry.tirionReverted || 0;
      acc.deferred += entry.deferredCount || 0;
      acc.improvements += entry.gateImproved ? 1 : 0;
      acc.regressions += entry.gateRegressed ? 1 : 0;
      acc.lastGate = entry.sonarGateAfter || acc.lastGate;
      return acc;
    },
    {
      cycles: 0,
      resumes: 0,
      applied: 0,
      reverted: 0,
      deferred: 0,
      improvements: 0,
      regressions: 0,
      lastGate: 'UNKNOWN'
    }
  );
}
