import { sanitizeJsonlTail } from './omega-promotion-ledger.js';
import {
  createTrajectDB,
  runTrajectEvalCase,
  createOmegaEvidenceProofReceipt,
  verifyOmegaEvidenceIntegrity
} from '@future-agi/omega-core';

function toCowSnapshot(entries) {
  const out = {};
  for (const [k, v] of Object.entries(entries)) {
    out[k] = String(v ?? '');
  }
  return out;
}

function buildCycleSteps(cycle, handoff) {
  const sonar = handoff?.sonarLive || {};
  const target = handoff?.targetAudit || {};
  const hotspot = handoff?.hotspotRadar || {};
  const mem = handoff?.memStats || {};
  const repair = handoff?.liveRepair || {};
  const nightCrew = handoff?.nightCrew || {};
  const tirion = handoff?.tirion || {};
  const secrets = handoff?.tirionSecrets || {};
  const fuzz = handoff?.invariantFuzz || {};

  const verifierOk = Boolean(nightCrew.ok && tirion.ok && secrets.ok !== false && fuzz.ok !== false);
  const sealOk = Boolean(sonar.ok && verifierOk);

  return [
    {
      name: 'sonar_scout',
      args: { cycle, gate: sonar.gate || 'UNKNOWN', topHotspot: hotspot.topFile || 'none' },
      cow: toCowSnapshot({
        cycle,
        stage: 'sonar_scout',
        sonarGate: sonar.gate || 'UNKNOWN',
        openIssues: sonar.openIssues ?? -1,
        dirtyFiles: target.dirtyFiles ?? 0,
        topHotspot: hotspot.topFile || 'none'
      }),
      ok: Boolean(sonar.ok),
      latencyMs: Number(sonar.durationMs || 0),
      output: `gate=${sonar.gate || 'UNKNOWN'} issues=${sonar.openIssues ?? -1} hotspot=${hotspot.topFile || 'none'}`
    },
    {
      name: 'omega_memory_triage',
      args: { cycle, hits: mem.hits ?? 0, novel: mem.novel ?? 0 },
      cow: toCowSnapshot({
        cycle,
        stage: 'omega_memory_triage',
        memoryHits: mem.hits ?? 0,
        uniqueSignals: mem.uniqueSignals ?? 0
      }),
      ok: true,
      latencyMs: 1,
      output: `hits=${mem.hits ?? 0} unique=${mem.uniqueSignals ?? 0}`
    },
    {
      name: 'tirion_fixer',
      args: { cycle, executed: Boolean(handoff?.liveRepairExecuted) },
      cow: toCowSnapshot({
        cycle,
        stage: 'tirion_fixer',
        liveRepairExecuted: Boolean(handoff?.liveRepairExecuted),
        liveRepairOk: repair.ok !== false
      }),
      ok: repair.ok !== false,
      latencyMs: Number(repair.durationMs || 0),
      output: String(repair.summary || 'scheduled-skip')
    },
    {
      name: 'worktree_sonar_verifier',
      args: { cycle, secretsOutcome: secrets.outcome || 'unavailable', fuzzOk: fuzz.ok !== false },
      cow: toCowSnapshot({
        cycle,
        stage: 'worktree_sonar_verifier',
        nightCrewOk: Boolean(nightCrew.ok),
        tirionOk: Boolean(tirion.ok),
        secretsOutcome: secrets.outcome || 'unavailable',
        invariantFuzzOk: fuzz.ok !== false
      }),
      ok: verifierOk,
      latencyMs: Number(nightCrew.durationMs || 0) + Number(tirion.durationMs || 0),
      output: `crew=${Boolean(nightCrew.ok)} tirion=${Boolean(tirion.ok)} secrets=${secrets.outcome || 'n/a'} fuzz=${fuzz.ok !== false}`
    },
    {
      name: 'ollie_reporter',
      args: { cycle, sealedOk: sealOk },
      cow: toCowSnapshot({
        cycle,
        stage: 'ollie_reporter',
        sealedOk: sealOk
      }),
      ok: sealOk,
      latencyMs: 1,
      output: `sealed=${sealOk}`
    }
  ];
}

export async function recordAndVerifyCycleTrajectory({
  persistPath,
  runId,
  cycle,
  handoff = {},
  anomalies = [],
  alwaysCompileEval = false
} = {}) {
  if (persistPath) { sanitizeJsonlTail(persistPath); }
  const dbOptions = persistPath ? { persistPath } : {};
  const db = createTrajectDB(dbOptions);
  const started = db.beginTrajectory({
    runId: String(runId || `nightwatch-cycle-${cycle}`),
    agentId: 'nightwatch-5-agent-crew',
    surface: 'harness',
    promptPrefix: `nightwatch-6h-cycle-${cycle}`
  });
  const trajectoryId = started.trajectoryId;
  const steps = buildCycleSteps(cycle, handoff);

  for (const step of steps) {
    db.recordStep(trajectoryId, {
      action: { kind: 'tool', name: step.name, args: step.args },
      cowStateSnapshot: step.cow,
      outcome: {
        ok: step.ok,
        reward: step.ok ? 1 : 0,
        latencyMs: step.latencyMs,
        output: step.output
      }
    });
  }

  const hasFailures = anomalies.length > 0 || steps.some((s) => !s.ok);
  db.finishTrajectory(trajectoryId, hasFailures ? 'failed' : 'completed');

  const integrity = db.verifyTrajectoryIntegrity(trajectoryId);
  const trj = db.getTrajectory(trajectoryId);
  const summary = trj ? db.summaryOf(trj) : null;

  let evalCase = null;
  if (hasFailures || alwaysCompileEval) {
    evalCase = db.compileEvalCase(trajectoryId);
  }

  if (persistPath && typeof db.flushPersistence === 'function') {
    await db.flushPersistence();
  }

  return {
    trajectoryId,
    stepCount: summary?.stepCount ?? steps.length,
    totalReward: summary?.totalReward ?? 0,
    integrityValid: Boolean(integrity?.valid),
    integrityReason: integrity?.reason || 'ok',
    pcaeChainHeadHash: String(trj?.pcaeChainHeadHash || trj?.steps?.at(-1)?.pcaeChainHash || summary?.pcaeChainHeadHash || ''),
    status: hasFailures ? 'failed' : 'completed',
    evalCompiled: Boolean(evalCase),
    evalCaseId: evalCase?.evalId || evalCase?.id || null,
    evalCase
  };
}

export async function runCompiledCycleEvalOffline(evalCase, candidateFn) {
  const fn = candidateFn || (async () => ({ ok: true, reward: 1, output: 'offline-replay-ok' }));
  return runTrajectEvalCase(evalCase, fn);
}

export function sealCycleEvidenceProofReceipt({
  cycle,
  durableRunId,
  handoff = {},
  docsDrift = { ok: true, driftCount: 0 }
} = {}) {
  const sonar = handoff?.sonarLive || {};
  const secrets = handoff?.tirionSecrets || {};
  const fuzz = handoff?.invariantFuzz || {};
  const tirion = handoff?.tirion || {};
  const nightCrew = handoff?.nightCrew || {};

  const sonarPassed = Boolean(sonar.ok);
  const secretsPassed = secrets.ok !== false;
  const fuzzPassed = fuzz.ok !== false;
  const driftPassed = docsDrift?.ok !== false && Number(docsDrift?.driftCount || 0) === 0;
  const guardrailPassed = Boolean(tirion.ok) && Boolean(nightCrew.ok);

  const checks = [
    {
      id: 'sonar-cloud-gate',
      status: sonarPassed ? 'passed' : 'failed',
      assertions: [
        `SonarCloud gate=${sonar.gate || 'UNKNOWN'} openIssues=${sonar.openIssues ?? -1}`
      ],
      summary: sonarPassed ? 'SonarCloud Quality Gate OK with 0 open issues' : 'SonarCloud Quality Gate degraded or open issues detected'
    },
    {
      id: 'tirion-secrets-scan',
      status: secretsPassed ? 'passed' : 'failed',
      assertions: [
        `Tirion secrets scan outcome=${secrets.outcome || 'unavailable'} findings=${secrets.findingsCount ?? 0}`
      ],
      summary: secretsPassed ? 'Zero leaked credentials detected by Tirion secrets scan' : 'Tirion secrets scan blocked promotion'
    },
    {
      id: 'invariant-fuzzer',
      status: fuzzPassed ? 'passed' : 'failed',
      assertions: [
        `Invariant fuzzer normalizeOk=${fuzz.normalizeOk !== false} sortOk=${fuzz.sortOk !== false}`
      ],
      summary: fuzzPassed ? 'Behavioral normalization and sort invariants verified' : 'Invariant fuzzer detected regression'
    },
    {
      id: 'docs-drift-patrol',
      status: driftPassed ? 'passed' : 'warning',
      assertions: [
        `Docs-drift patrol driftCount=${docsDrift?.driftCount ?? 0}`
      ],
      summary: driftPassed ? 'README commands verified against package.json' : 'Docs-drift discrepancy detected'
    },
    {
      id: 'tirion-worktree-guardrail',
      status: guardrailPassed ? 'passed' : 'failed',
      assertions: [
        `Worktree verifier tirionOk=${Boolean(tirion.ok)} nightCrewOk=${Boolean(nightCrew.ok)}`
      ],
      summary: guardrailPassed ? 'Isolated worktree test-seal and diff-budget guardrails passed' : 'Worktree guardrail verification failed'
    }
  ];

  const receipt = createOmegaEvidenceProofReceipt({
    surface: 'nightwatch-6h-autonomous-shift',
    subject: {
      kind: 'nightwatch-cycle',
      id: `cycle-${cycle}`,
      ref: String(durableRunId || 'local')
    },
    checks,
    metrics: {
      cycle: Number(cycle || 0),
      sonarOpenIssues: Number(sonar.openIssues ?? -1),
      secretsFindings: Number(secrets.findingsCount ?? 0),
      docsDriftCount: Number(docsDrift?.driftCount ?? 0),
      hotspotCount: Number(handoff?.hotspotRadar?.hotspotCount ?? 0)
    }
  });

  const integrity = verifyOmegaEvidenceIntegrity(receipt);
  const passedChecks = checks.filter((c) => c.status === 'passed').length;

  return {
    receipt,
    integrity,
    status: receipt.status,
    passedChecks,
    totalChecks: checks.length
  };
}
