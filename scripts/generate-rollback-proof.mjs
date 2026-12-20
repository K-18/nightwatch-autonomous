import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OmegaCrewMemory } from '../src/omega-crew/memory.js';
import { runOrResumeCycleWorkflow, describeNightwatchWorkflowGraph } from '../src/omega-crew/workflow.js';
import { evaluateAndRecordCyclePromotion, computePromotionLedgerAnchor, verifyPromotionLedgerFile } from '../src/omega-crew/omega-promotion-ledger.js';
import { runCycleFailureHeal } from '../src/omega-crew/self-healer.js';
import { recordAndVerifyCycleTrajectory } from '../src/omega-crew/omega-traject-proof.js';
import { runFiveLayerTamperLab } from '../src/omega-crew/tamper-lab.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-rollback-proof-'));
try {
  const memPath = path.join(tmp, 'omega-memory.json');
  const wfPath = path.join(tmp, 'omega-workflow.json');
  const ledgerPath = path.join(tmp, 'omega-promotion-ledger.jsonl');
  const trajectPath = path.join(tmp, 'omega-trajectdb.jsonl');
  const crewMemory = new OmegaCrewMemory(memPath);

  // Phase 1: Healthy cycle promoted cleanly (Tirion branch executed)
  const healthyHandoff = {
    sonarLive: { ok: true, gate: 'OK', openIssues: 0, durationMs: 2 },
    tirionSecrets: { available: true, ok: true, outcome: 'clean', findingsCount: 0 },
    invariantFuzz: { ok: true, normalizeOk: true, sortOk: true, casesTested: 40 },
    shadowCanary: { ok: true, passed: true, matched: 4, total: 4, mutationDetected: false },
    tirion: { ok: true, status: 0, durationMs: 1, summary: 'tirion-verified' },
    nightCrew: { ok: true, status: 0, durationMs: 1, summary: 'night-crew-clean' }
  };
  const promoted = evaluateAndRecordCyclePromotion({
    ledgerPath,
    cycle: 1,
    durableRunId: 'best-tier-immune-proof',
    handoff: healthyHandoff
  });

  // Phase 2: Simulated degraded candidate (SonarCloud ERROR + leaked secret + canary drift)
  // Omega decisionStep routes around side-effecting tirion-fixer -> quarantine-guard
  const degradedWf = await runOrResumeCycleWorkflow({
    cycle: 2,
    threadId: 'best-tier-immune-proof-c2',
    targetRepo: tmp,
    runLiveRepair: true,
    breakerState: 'CLOSED',
    crewMemory,
    workflowStorePath: wfPath,
    adapters: {
      pollLiveSonar: async () => ({ ok: false, gate: 'ERROR', openIssues: 2, durationMs: 2 }),
      inspectTargetRepo: (repoDir) => ({ ok: true, targetRepo: repoDir, dirtyFiles: 1, durationMs: 1 }),
      runHotspotRadarScan: () => ({ ok: true, hotspotCount: 1, topHotspots: [{ file: 'src/shift-metrics.js', score: 92 }], topFile: 'src/shift-metrics.js' }),
      runTirionRepoProfile: () => ({ available: true, ok: true, status: 'ok' }),
      runNodeScript: async () => ({ ok: true, status: 0, durationMs: 2, summary: 'ok' }),
      runTirionSecretsGate: () => ({ available: true, ok: false, outcome: 'leaked', findingsCount: 1 }),
      runInvariantFuzzGate: () => ({ ok: true, normalizeOk: true, sortOk: true, casesTested: 40 }),
      runShadowCanaryGate: () => ({ ok: false, passed: false, matched: 2, total: 4, mutationDetected: true })
    }
  });

  const rejected = evaluateAndRecordCyclePromotion({
    ledgerPath,
    cycle: 2,
    durableRunId: 'best-tier-immune-proof',
    handoff: degradedWf.handoff || {}
  });

  const healed = runCycleFailureHeal({
    ledgerPath,
    cycle: 2,
    durableRunId: 'best-tier-immune-proof',
    targetRepo: process.cwd(),
    previousPromotedDecisionId: promoted.ledgerEntryId,
    reason: 'sonar-ERROR:2,tirion-secrets-leaked,shadow-canary-drift'
  });

  const traject = await recordAndVerifyCycleTrajectory({
    persistPath: trajectPath,
    runId: degradedWf.runId,
    cycle: 2,
    handoff: degradedWf.handoff || {},
    anomalies: ['sonar-ERROR:2', 'tirion-secrets-leaked', 'shadow-canary-drift']
  });

  const memoryLesson = await crewMemory.recordFailureLesson(2, {
    targetFile: 'src/shift-metrics.js',
    reason: 'sonar-ERROR:2,tirion-secrets-leaked,shadow-canary-drift',
    anomalies: ['sonar-ERROR:2', 'tirion-secrets-leaked', 'shadow-canary-drift']
  });

  const anchor = computePromotionLedgerAnchor(ledgerPath);
  const ledgerVerify = verifyPromotionLedgerFile(ledgerPath, {
    expectedMinEntries: anchor.entries,
    expectedAnchor: anchor
  });
  const tamperLab = runFiveLayerTamperLab({ shiftDir: path.resolve('runs', 'shift-6h-proof'), repoRoot: process.cwd() });
  const graph = describeNightwatchWorkflowGraph();

  const payload = {
    schemaVersion: 'nightwatch-rollback-immune-proof-v1',
    generatedAt: new Date().toISOString(),
    workflowGraph: {
      workflowId: graph.workflowId,
      graphFingerprint: graph.graphFingerprint,
      decisionNodeId: graph.decisionNodeId,
      branches: graph.branches
    },
    phase1Promoted: {
      decision: promoted.decision,
      ledgerEntryId: promoted.ledgerEntryId,
      chainValid: promoted.chainValid
    },
    phase2BlockedAndRolledBack: {
      takenBranch: degradedWf.takenBranch,
      quarantineBypassedMutation: Boolean(degradedWf.handoff?.quarantineBypassedMutation),
      handoffReceiptCount: degradedWf.handoffReceiptCount,
      verifiedHandoffState: degradedWf.handoff?.verifiedHandoff?.verified === false ? 'REFUTED_MUTUAL_EXCLUSION' : 'unexpected',
      promotionDecision: rejected.decision,
      rollbackTriggered: healed.rollbackTriggered,
      rollbackDecision: healed.rollback?.decision || null,
      rollbackRef: healed.rollback?.rollbackRef || null,
      trajectEvalCompiled: Boolean(traject.evalCompiled),
      pcaeIntegrityValid: Boolean(traject.integrityValid),
      memoryLessonRecorded: Boolean(memoryLesson.recorded)
    },
    cryptographicSeal: {
      ledgerEntries: ledgerVerify.entries,
      chainValid: ledgerVerify.chainValid,
      anchorValid: ledgerVerify.anchorValid,
      anchorDigest: anchor.anchorDigest,
      tamperLabCaught: tamperLab.caughtCount + '/' + tamperLab.totalAttacks,
      allDefensesHeld: tamperLab.allDefensesHeld
    }
  };

  const outJsonPath = path.resolve('docs', 'ROLLBACK_IMMUNE_PROOF.json');
  const outShaPath = path.resolve('docs', 'ROLLBACK_IMMUNE_PROOF.json.sha256');
  const jsonText = JSON.stringify(payload, null, 2) + '\n';
  fs.writeFileSync(outJsonPath, jsonText, 'utf8');
  const digest = crypto.createHash('sha256').update(jsonText, 'utf8').digest('hex');
  fs.writeFileSync(outShaPath, digest + '  docs/ROLLBACK_IMMUNE_PROOF.json\n', 'utf8');

  if (
    payload.phase2BlockedAndRolledBack.takenBranch !== 'quarantine-guard' ||
    !payload.phase2BlockedAndRolledBack.rollbackTriggered ||
    payload.phase2BlockedAndRolledBack.rollbackRef !== promoted.ledgerEntryId ||
    !payload.cryptographicSeal.anchorValid ||
    !payload.cryptographicSeal.allDefensesHeld
  ) {
    throw new Error('Rollback immune proof invariant failed: ' + jsonText);
  }

  console.log('PASS: Sealed docs/ROLLBACK_IMMUNE_PROOF.json sha256=' + digest.slice(0, 16) + ' branch=' + degradedWf.takenBranch + ' rollbackRef=' + healed.rollback.rollbackRef + ' tamperLab=' + payload.cryptographicSeal.tamperLabCaught);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
