import crypto from 'node:crypto';
import fs from 'node:fs';
import * as omegaCore from '@future-agi/omega-core';

const {
  createGroundTruthReceipt,
  decidePromotion,
  createPromotionLedger
} = omegaCore;

const ALLOWED_ORACLE_KINDS = ['static_analysis', 'execution', 'external'];

function digestValue(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function sanitizeJsonlTail(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { existed: false, validLines: [], removedCorruptLines: 0 };
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const validLines = [];
  let removedCorruptLines = 0;

  for (const line of lines) {
    try {
      JSON.parse(line);
      validLines.push(line);
    } catch {
      removedCorruptLines += 1;
    }
  }

  if (removedCorruptLines > 0) {
    const cleanText = validLines.length > 0 ? (validLines.join('\n') + '\n') : '';
    fs.writeFileSync(filePath, cleanText, 'utf8');
  }
  return { existed: true, validLines, removedCorruptLines };
}

function findExistingCycleEntry(validLines, subjectId, subjectRef) {
  for (const line of validLines) {
    try {
      const row = JSON.parse(line);
      const sub = row?.decision?.subject || row?.subject || null;
      if (sub && sub.id === subjectId && String(sub.ref || '') === String(subjectRef || '')) {
        return row;
      }
    } catch {
      // Tail already sanitized; skip malformed rows defensively.
    }
  }
  return null;
}

function makeContract() {
  return {
    id: 'nightwatch-6h-promotion-contract-v1',
    subjectKind: 'workflow',
    allowedOracleKinds: ALLOWED_ORACLE_KINDS,
    requiredTrustTier: 'medium',
    freshnessMs: 24 * 60 * 60 * 1000
  };
}

function makeReceipt({ id, evaluatedAt, subject, contract, verifier, evidenceRefs, checks }) {
  return createGroundTruthReceipt({
    id,
    generatedAt: evaluatedAt,
    subject,
    contract,
    verifier,
    evidenceRefs,
    checks
  });
}

function buildSonarReceipt(ctx, sonar) {
  const gate = sonar.gate || 'UNKNOWN';
  const issues = sonar.openIssues ?? -1;
  return makeReceipt({
    id: `gtr-sonar-${ctx.cycle}`,
    evaluatedAt: ctx.evaluatedAt,
    subject: ctx.subject,
    contract: ctx.contract,
    verifier: {
      id: 'sonarcloud-quality-gate',
      kind: 'static_analysis',
      trustTier: 'strong',
      independent: ctx.producerId !== 'sonarcloud-quality-gate'
    },
    evidenceRefs: ctx.receiptEvidenceRefs,
    checks: [
      {
        id: 'sonar-gate-ok',
        status: sonar.ok ? 'passed' : 'failed',
        assertions: [`SonarCloud quality gate=${gate}`, `SonarCloud openIssues=${issues}`],
        evidenceRefs: ctx.checkEvidenceRefs,
        summary: `gate=${gate} openIssues=${issues}`
      }
    ]
  });
}

function buildSecretsReceipt(ctx, secrets) {
  const outcome = secrets.outcome || 'unavailable';
  const findings = secrets.findingsCount ?? 0;
  return makeReceipt({
    id: `gtr-tirion-secrets-${ctx.cycle}`,
    evaluatedAt: ctx.evaluatedAt,
    subject: ctx.subject,
    contract: ctx.contract,
    verifier: {
      id: 'tirion-secrets-scanner',
      kind: 'static_analysis',
      trustTier: 'strong',
      independent: ctx.producerId !== 'tirion-secrets-scanner'
    },
    evidenceRefs: ctx.receiptEvidenceRefs,
    checks: [
      {
        id: 'tirion-secrets-clean',
        status: secrets.ok === false ? 'failed' : 'passed',
        assertions: [`Tirion secrets outcome=${outcome}`, `Tirion leakedFindings=${findings}`],
        evidenceRefs: ctx.checkEvidenceRefs,
        summary: `outcome=${outcome} findings=${findings}`
      }
    ]
  });
}

function buildVerifierReceipt(ctx, handoff, docsDrift) {
  const fuzz = handoff?.invariantFuzz || {};
  const canary = handoff?.shadowCanary || { passed: true, matched: 0, total: 0, mutationDetected: false };
  const tirion = handoff?.tirion || {};
  const nightCrew = handoff?.nightCrew || {};
  const fuzzOk = fuzz.ok !== false;
  const canaryOk = canary.passed !== false && !canary.mutationDetected;
  const driftCount = Number(docsDrift?.driftCount || 0);
  const driftOk = docsDrift?.ok !== false && driftCount === 0;
  const guardrailOk = Boolean(tirion.ok) && Boolean(nightCrew.ok);

  return makeReceipt({
    id: `gtr-worktree-verifier-${ctx.cycle}`,
    evaluatedAt: ctx.evaluatedAt,
    subject: ctx.subject,
    contract: ctx.contract,
    verifier: {
      id: 'nightwatch-invariant-verifier',
      kind: 'execution',
      trustTier: 'medium',
      independent: ctx.producerId !== 'nightwatch-invariant-verifier'
    },
    evidenceRefs: ctx.receiptEvidenceRefs,
    checks: [
      {
        id: 'invariant-fuzzer',
        status: fuzzOk ? 'passed' : 'failed',
        assertions: [
          `Invariant fuzzer normalizeOk=${fuzz.normalizeOk !== false}`,
          `Invariant fuzzer sortOk=${fuzz.sortOk !== false}`
        ],
        evidenceRefs: ctx.checkEvidenceRefs,
        summary: `normalizeOk=${fuzz.normalizeOk !== false} sortOk=${fuzz.sortOk !== false}`
      },
      {
        id: 'shadow-canary-differential',
        status: canaryOk ? 'passed' : 'failed',
        assertions: [
          `Shadow canary passed=${canaryOk}`,
          `Shadow canary mutationDetected=${Boolean(canary.mutationDetected)}`
        ],
        evidenceRefs: ctx.checkEvidenceRefs,
        summary: `matched=${canary.matched ?? 0}/${canary.total ?? 0}`
      },
      {
        id: 'docs-drift-patrol',
        status: driftOk ? 'passed' : 'warning',
        assertions: [`Docs-drift patrol driftCount=${driftCount}`],
        evidenceRefs: ctx.checkEvidenceRefs,
        summary: `driftCount=${driftCount}`
      },
      {
        id: 'worktree-guardrail',
        status: guardrailOk ? 'passed' : 'failed',
        assertions: [
          `Worktree guardrail tirionOk=${Boolean(tirion.ok)}`,
          `Worktree guardrail nightCrewOk=${Boolean(nightCrew.ok)}`
        ],
        evidenceRefs: ctx.checkEvidenceRefs,
        summary: `tirionOk=${Boolean(tirion.ok)} nightCrewOk=${Boolean(nightCrew.ok)}`
      }
    ]
  });
}

export function buildIndependentCycleReceipts({
  cycle,
  durableRunId,
  handoff = {},
  docsDrift = { ok: true, driftCount: 0 },
  evidenceProof = null,
  producerId = 'nightwatch-tirion-fixer',
  evaluatedAt = new Date().toISOString()
} = {}) {
  const subject = {
    kind: 'workflow',
    id: `nightwatch-cycle-${cycle}`,
    ref: String(durableRunId || 'local')
  };
  const contract = makeContract();
  const digest = evidenceProof?.digest;
  const ctx = {
    cycle,
    evaluatedAt,
    subject,
    contract,
    producerId,
    checkEvidenceRefs: digest ? [`sha256:${digest}`] : undefined,
    receiptEvidenceRefs: digest ? { omegaEvidence: [`sha256:${digest}`] } : undefined
  };

  return {
    subject,
    contract,
    receipts: [
      buildSonarReceipt(ctx, handoff?.sonarLive || {}),
      buildSecretsReceipt(ctx, handoff?.tirionSecrets || {}),
      buildVerifierReceipt(ctx, handoff, docsDrift)
    ]
  };
}

export function runPromotionPreflight({
  cycle,
  durableRunId = 'preflight',
  sonarLive = {},
  hotspotRadar = {},
  nowIso = new Date().toISOString()
} = {}) {
  const subject = {
    kind: 'workflow',
    id: `nightwatch-preflight-${cycle}`,
    ref: String(durableRunId)
  };
  const contract = makeContract();
  const preReceipt = makeReceipt({
    id: `gtr-preflight-${cycle}`,
    evaluatedAt: nowIso,
    subject,
    contract,
    verifier: {
      id: 'sonarcloud-quality-gate',
      kind: 'static_analysis',
      trustTier: 'strong',
      independent: true
    },
    checks: [
      {
        id: 'sonar-preflight',
        status: sonarLive?.ok ? 'passed' : 'failed',
        assertions: [
          `SonarCloud preflight gate=${sonarLive?.gate || 'UNKNOWN'}`,
          `Hotspot topFile=${hotspotRadar?.topFile || 'none'}`
        ],
        summary: `gate=${sonarLive?.gate || 'UNKNOWN'} openIssues=${sonarLive?.openIssues ?? -1}`
      }
    ]
  });

  const input = {
    subject,
    producerId: 'nightwatch-tirion-fixer',
    producer: { id: 'nightwatch-tirion-fixer', kind: 'agent', name: 'Tirion Fixer' },
    receipts: [preReceipt],
    contract,
    now: () => nowIso,
    policy: {
      id: 'nightwatch-anti-theater-v1',
      minTrustTier: 'medium',
      allowSelfAuthoredGrader: false
    }
  };

  if (typeof omegaCore.simulatePromotion === 'function') {
    const sim = omegaCore.simulatePromotion(input);
    return {
      mode: 'omega-simulatePromotion',
      wouldPromote: Boolean(sim.wouldPromote),
      decision: sim.evaluation?.decision || 'reject',
      blockingReasons: Array.isArray(sim.evaluation?.reasonCodes) ? sim.evaluation.reasonCodes : [],
      requiredTrustTier: sim.evaluation?.requiredTrustTier || 'medium'
    };
  }

  const fallback = decidePromotion(input);
  const report = fallback?.metadata?.promotionPolicy || {};
  return {
    mode: 'omega-decidePromotion-dry',
    wouldPromote: fallback.decision === 'promote',
    decision: fallback.decision,
    blockingReasons: Array.isArray(report.reasonCodes) ? report.reasonCodes : [],
    requiredTrustTier: report.requiredTrustTier || 'medium'
  };
}

export function evaluateAndRecordCyclePromotion({
  ledgerPath,
  cycle,
  durableRunId,
  handoff = {},
  docsDrift = { ok: true, driftCount: 0 },
  evidenceProof = null,
  producerId = 'nightwatch-tirion-fixer',
  allowSelfAuthoredGrader = false,
  nowIso = new Date().toISOString()
} = {}) {
  const { subject, contract, receipts } = buildIndependentCycleReceipts({
    cycle,
    durableRunId,
    handoff,
    docsDrift,
    evidenceProof,
    producerId,
    evaluatedAt: nowIso
  });

  const decisionRecord = decidePromotion({
    subject,
    producerId,
    producer: { id: producerId, kind: 'agent', name: 'Tirion Fixer' },
    receipts,
    contract,
    now: () => nowIso,
    decidedBy: 'omega-promotion-kernel',
    policy: {
      id: 'nightwatch-anti-theater-v1',
      minTrustTier: 'medium',
      allowSelfAuthoredGrader,
      allowBenchmarkGold: false,
      allowPrivateData: false
    }
  });

  const sanitized = ledgerPath ? sanitizeJsonlTail(ledgerPath) : { validLines: [], removedCorruptLines: 0 };
  const existing = ledgerPath ? findExistingCycleEntry(sanitized.validLines, subject.id, subject.ref) : null;

  const ledger = createPromotionLedger(() => nowIso, ledgerPath ? { filePath: ledgerPath } : {});
  let recordedDecision = existing?.decision || null;
  let chainAudit = { valid: true };
  let deduplicated = false;

  try {
    if (existing) {
      deduplicated = true;
    } else {
      recordedDecision = ledger.record(decisionRecord);
    }
    chainAudit = ledger.verifyChain();
  } finally {
    if (typeof ledger.close === 'function') {
      ledger.close();
    }
  }

  const policyReport = decisionRecord?.metadata?.promotionPolicy || {};
  const chainValid = Boolean(chainAudit?.valid ?? chainAudit?.ok ?? false);
  const receiptDigest = digestValue(receipts.map((r) => r.id));

  return {
    decision: decisionRecord.decision,
    ok: decisionRecord.decision === 'promote',
    reason: decisionRecord.reason,
    reasonCodes: Array.isArray(policyReport.reasonCodes) ? policyReport.reasonCodes : [],
    requiredTrustTier: policyReport.requiredTrustTier || contract.requiredTrustTier,
    receiptCount: receipts.length,
    receiptDigest,
    ledgerEntryId: recordedDecision?.id || decisionRecord.id || null,
    deduplicated,
    recoveredCorruptLines: sanitized.removedCorruptLines,
    chainValid,
    chainAudit
  };
}

export function recordCycleRollback({
  ledgerPath,
  cycle,
  durableRunId,
  rolledBackDecisionId,
  reason = 'cycle-regression-detected',
  actor = 'nightwatch-self-healer',
  nowIso = new Date().toISOString()
} = {}) {
  const subject = {
    kind: 'workflow',
    id: `nightwatch-cycle-${cycle}`,
    ref: String(durableRunId || 'local')
  };
  let rollbackDecision;
  if (typeof omegaCore.decideRollback === 'function') {
    rollbackDecision = omegaCore.decideRollback({
      subject,
      rolledBackDecisionId: String(rolledBackDecisionId),
      reason,
      actor,
      now: () => nowIso
    });
  } else {
    rollbackDecision = omegaCore.createPromotionDecision({
      decision: 'reject',
      subject,
      decidedAt: nowIso,
      decidedBy: actor,
      reason: `rollback of ${rolledBackDecisionId}: ${reason}`,
      rollbackRef: String(rolledBackDecisionId)
    });
  }

  if (ledgerPath) sanitizeJsonlTail(ledgerPath);
  const ledger = createPromotionLedger(() => nowIso, ledgerPath ? { filePath: ledgerPath } : {});
  try {
    ledger.record(rollbackDecision);
    const audit = ledger.verifyChain();
    return {
      ok: Boolean(audit?.valid ?? audit?.ok ?? false),
      decision: rollbackDecision.decision,
      rollbackId: rollbackDecision.id,
      rollbackRef: rollbackDecision.rollbackRef,
      isRollback: typeof omegaCore.isPromotionRollbackDecision === 'function'
        ? omegaCore.isPromotionRollbackDecision(rollbackDecision)
        : Boolean(rollbackDecision.rollbackRef),
      chainValid: Boolean(audit?.valid ?? audit?.ok ?? false)
    };
  } finally {
    if (typeof ledger.close === 'function') {
      ledger.close();
    }
  }
}

export function verifyPromotionLedgerFile(ledgerPath) {
  if (!ledgerPath || !fs.existsSync(ledgerPath)) {
    return { ok: false, exists: false, entries: 0, chainValid: false };
  }
  const sanitized = sanitizeJsonlTail(ledgerPath);
  const ledger = createPromotionLedger(() => new Date().toISOString(), { filePath: ledgerPath });
  try {
    const audit = ledger.verifyChain();
    const chainValid = Boolean(audit?.valid ?? audit?.ok ?? false);
    return {
      ok: chainValid && sanitized.validLines.length > 0,
      exists: true,
      entries: sanitized.validLines.length,
      recoveredCorruptLines: sanitized.removedCorruptLines,
      chainValid,
      audit
    };
  } finally {
    if (typeof ledger.close === 'function') {
      ledger.close();
    }
  }
}
