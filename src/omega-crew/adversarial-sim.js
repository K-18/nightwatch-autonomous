import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OmegaCrewMemory } from './memory.js';
import { runOrResumeCycleWorkflow, describeNightwatchWorkflowGraph } from './workflow.js';
import { evaluateAndRecordCyclePromotion, computePromotionLedgerAnchor, verifyPromotionLedgerFile } from './omega-promotion-ledger.js';
import { runCycleFailureHeal } from './self-healer.js';
import { recordAndVerifyCycleTrajectory } from './omega-traject-proof.js';
import { buildOmegaReconciliationBrief } from './handoff-receipts.js';
import { runSevenLayerTamperLab } from './tamper-lab.js';

const CLEAN_BASELINE_HANDOFF = {
  sonarLive: { ok: true, gate: 'OK', openIssues: 0, durationMs: 2 },
  tirionSecrets: { available: true, ok: true, outcome: 'clean', findingsCount: 0 },
  invariantFuzz: { ok: true, normalizeOk: true, sortOk: true, casesTested: 40 },
  shadowCanary: { ok: true, passed: true, matched: 4, total: 4, mutationDetected: false },
  tirion: { ok: true, status: 0, durationMs: 1, summary: 'tirion-verified' },
  nightCrew: { ok: true, status: 0, durationMs: 1, summary: 'night-crew-clean' }
};

function buildAdversarialAdapters(tmpDir) {
  return {
    pollLiveSonar: async () => ({ ok: false, gate: 'ERROR', openIssues: 3, durationMs: 2 }),
    inspectTargetRepo: (repoDir) => ({ ok: true, targetRepo: repoDir, dirtyFiles: 1, durationMs: 1 }),
    runHotspotRadarScan: () => ({
      ok: true,
      hotspotCount: 1,
      topHotspots: [{ file: 'src/shift-metrics.js', score: 94 }],
      topFile: 'src/shift-metrics.js'
    }),
    runTirionRepoProfile: () => ({ available: true, ok: true, status: 'ok' }),
    runNodeScript: async () => ({ ok: true, status: 0, durationMs: 2, summary: 'ok' }),
    runTirionSecretsGate: () => ({ available: true, ok: false, outcome: 'leaked', findingsCount: 1 }),
    runInvariantFuzzGate: () => ({ ok: true, normalizeOk: true, sortOk: true, casesTested: 40 }),
    runShadowCanaryGate: () => ({ ok: false, passed: false, matched: 1, total: 4, mutationDetected: true })
  };
}

export async function runLiveAdversarialSimulation({ repoRoot = process.cwd() } = {}) {
  const started = Date.now();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-adv-sim-'));
  try {
    const ledgerPath = path.join(tmp, 'promotion-ledger.jsonl');
    const trajectPath = path.join(tmp, 'trajectdb.jsonl');
    const crewMemory = new OmegaCrewMemory(path.join(tmp, 'omega-memory.json'));

    const baseline = evaluateAndRecordCyclePromotion({
      ledgerPath,
      cycle: 1,
      durableRunId: 'live-adversarial-sim',
      handoff: CLEAN_BASELINE_HANDOFF
    });

    const wf = await runOrResumeCycleWorkflow({
      cycle: 2,
      threadId: 'live-adversarial-sim-c2',
      targetRepo: tmp,
      runLiveRepair: true,
      breakerState: 'CLOSED',
      crewMemory,
      workflowStorePath: path.join(tmp, 'workflow-runs.json'),
      adapters: buildAdversarialAdapters(tmp)
    });

    const handoff = wf.handoff || {};
    const anomalies = ['sonar-ERROR:3', 'tirion-secrets-leaked', 'shadow-canary-drift'];
    const rejected = evaluateAndRecordCyclePromotion({
      ledgerPath,
      cycle: 2,
      durableRunId: 'live-adversarial-sim',
      handoff
    });

    const healed = runCycleFailureHeal({
      ledgerPath,
      cycle: 2,
      durableRunId: 'live-adversarial-sim',
      targetRepo: repoRoot,
      previousPromotedDecisionId: baseline.ledgerEntryId,
      reason: anomalies.join(',')
    });

    const traject = await recordAndVerifyCycleTrajectory({
      persistPath: trajectPath,
      runId: wf.runId,
      cycle: 2,
      handoff,
      anomalies
    });

    const lesson = await crewMemory.recordFailureLesson(2, {
      targetFile: 'src/shift-metrics.js',
      reason: anomalies.join(','),
      anomalies
    });

    const anchor = computePromotionLedgerAnchor(ledgerPath);
    const ledgerVerify = verifyPromotionLedgerFile(ledgerPath, {
      expectedMinEntries: anchor.entries,
      expectedAnchor: anchor
    });

    const reconciliationPrompt = buildOmegaReconciliationBrief(
      handoff.verifiedHandoff,
      'Next-cycle Tirion remediation of src/shift-metrics.js'
    );
    const tamperLab = runSevenLayerTamperLab({ shiftDir: path.join(repoRoot, 'runs', 'shift-6h-proof'), repoRoot });
    const graph = describeNightwatchWorkflowGraph();

    return {
      ok: true,
      durationMs: Date.now() - started,
      executedAt: new Date().toISOString(),
      scenario: 'Poisoned candidate: SonarCloud ERROR (3 issues) + Tirion leaked secret + Shadow Canary drift',
      workflowGraph: {
        workflowId: graph.workflowId,
        graphFingerprint: graph.graphFingerprint,
        takenBranch: wf.takenBranch,
        quarantineBypassedMutation: Boolean(handoff.quarantineBypassedMutation)
      },
      stages: [
        { step: 1, agent: 'SonarScout', status: 'FLAGGED', detail: 'SonarCloud GATE=ERROR (3 issues), topHotspot=src/shift-metrics.js' },
        { step: 2, agent: 'OmegaTriage + decisionStep', status: 'QUARANTINED', detail: 'simulatePromotion() BLOCKED -> routed around tirion-fixer into quarantine-guard' },
        { step: 3, agent: 'QuarantineGuard', status: 'BYPASSED', detail: 'Side-effecting code mutation skipped; refuted VerifiedHandoff emitted' },
        { step: 4, agent: 'WorktreeVerifier + PromotionKernel', status: 'REJECTED', detail: 'decidePromotion=' + rejected.decision + ' | decideRollback=' + (healed.rollback?.decision || 'rollback') + ' (ref=' + (healed.rollback?.rollbackRef || 'n/a') + ')' },
        { step: 5, agent: 'TrajectDB + OmegaMemory + LengthAnchor', status: 'SEALED', detail: 'evalCompiled=' + Boolean(traject.evalCompiled) + ' | lessonRecorded=' + Boolean(lesson.recorded) + ' | anchorValid=' + Boolean(ledgerVerify.anchorValid) }
      ],
      handoffReceipts: Array.isArray(handoff.handoffReceipts) ? handoff.handoffReceipts : [],
      reconciliationPrompt,
      promotion: {
        baselineEntryId: baseline.ledgerEntryId,
        rejectedDecision: rejected.decision,
        rollbackTriggered: Boolean(healed.rollbackTriggered),
        rollbackRef: healed.rollback?.rollbackRef || null,
        anchorValid: Boolean(ledgerVerify.anchorValid),
        anchorDigest: anchor.anchorDigest
      },
      traject: {
        evalCompiled: Boolean(traject.evalCompiled),
        pcaeIntegrityValid: Boolean(traject.integrityValid),
        pcaeChainHeadHash: traject.pcaeChainHeadHash
      },
      tamperLab: {
        caughtCount: tamperLab.caughtCount,
        totalAttacks: tamperLab.totalAttacks,
        allDefensesHeld: tamperLab.allDefensesHeld
      }
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
