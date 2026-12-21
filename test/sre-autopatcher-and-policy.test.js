import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  loadRepoPolicy,
  isProtectedPath,
  evaluatePolicyGuardrails,
  matchesPolicyPattern
} from '../src/omega-crew/repo-policy.js';
import {
  runOvernightSreAutopatcher,
  readLatestSreAutopatchReceipt
} from '../src/omega-crew/overnight-sre-autopatcher.js';
import { runOrResumeCycleWorkflow } from '../src/omega-crew/workflow.js';
import { createDashboardServer } from '../src/dashboard.js';

test('Team Policy Contract loads .nightwatch.json and enforces protectedPaths & budgets', () => {
  const policy = loadRepoPolicy(process.cwd());
  assert.equal(policy.loadedFromFile, true);
  assert.equal(policy.schemaVersion, 'nightwatch-policy-v1');
  assert.equal(matchesPolicyPattern('.github/workflows/ci.yml', '.github/workflows/**'), true);
  assert.equal(isProtectedPath('src/omega-crew/merkle-proof.js', policy).protected, true);
  assert.equal(isProtectedPath('src/shift-metrics.js', policy).protected, false);

  const blocked = evaluatePolicyGuardrails({
    policy,
    targetFile: 'src/omega-crew/merkle-proof.js',
    diffLines: 10,
    filesChanged: 1,
    chore: 'sonar-remediation'
  });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.blockers.some((b) => b.includes('policy:protected_path:')));

  const overBudget = evaluatePolicyGuardrails({
    policy,
    targetFile: 'src/shift-metrics.js',
    diffLines: 500,
    filesChanged: 9,
    chore: 'unit-test-generation'
  });
  assert.equal(overBudget.allowed, false);
  assert.equal(overBudget.blockers.length, 2);
});

test('Omega decisionStep routes to quarantine-guard when hotspot hits .nightwatch.json protectedPaths', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-policy-route-'));
  const storePath = path.join(tmpDir, 'wf.json');
  try {
    const result = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId: 'policy-route-test-' + Date.now(),
      targetRepo: process.cwd(),
      runLiveRepair: false,
      breakerState: 'CLOSED',
      workflowStorePath: storePath,
      crewMemory: {
        recordCycleSignals: async () => ({ hits: 0, novel: 2, uniqueSignals: 2 }),
        getFailureLessonsForTarget: () => [],
        getHumanDirectivesForTarget: () => []
      },
      adapters: {
        pollLiveSonar: async () => ({ ok: true, gate: 'OK', openIssues: 0, durationMs: 1 }),
        inspectTargetRepo: () => ({ dirtyFiles: 0 }),
        runHotspotRadarScan: () => ({ topFile: 'src/omega-crew/merkle-proof.js', hotspotCount: 1 }),
        runTirionRepoProfile: () => ({ ok: true, available: false, status: 'mock' }),
        runPracticalSreBacklog: () => ({ filesScanned: 1, exportCoveragePct: 100, untestedExportsCount: 0, complexityWarningsCount: 0, todoDebtCount: 0, supplyChain: { ok: true, findings: [] } }),
        runPromotionPreflight: () => ({ wouldPromote: true, blockingReasons: [] }),
        runNodeScript: async () => ({ ok: true, status: 0, durationMs: 1, summary: 'mock-ok' }),
        runTirionSecretsGate: () => ({ ok: true, outcome: 'clean', findingsCount: 0 }),
        runInvariantFuzzGate: () => ({ ok: true }),
        runShadowCanaryGate: () => ({ passed: true })
      }
    });

    assert.equal(result.takenBranch, 'quarantine-guard');
    assert.equal(result.handoff.policyEval.allowed, false);
    assert.ok(result.handoff.liveRepair.summary.includes('policy:protected_path:src/omega-crew/merkle-proof.js'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Active Overnight SRE Autopatcher generates & passes a real unit test in an isolated worktree without mutating main', () => {
  const beforeStatus = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-autopatch-out-'));
  try {
    const receipt = runOvernightSreAutopatcher({ repoRoot: process.cwd(), outputDir: tmpOut, maxCandidates: 6 });
    assert.equal(receipt.ok, true, 'Expected autopatcher to verify a real candidate test');
    assert.equal(receipt.mainWorkingTreeMutated, false);
    assert.equal(receipt.verification.nodeTestPassed, true);
    assert.equal(receipt.verification.existingTestsIntact, true);
    assert.equal(receipt.verification.policyCompliant, true);
    assert.equal(receipt.generatedTest.patchSha256.length, 64);
    assert.ok(receipt.patchPreview.includes('+++ b/test/autopatch-'));

    const persisted = readLatestSreAutopatchReceipt(tmpOut);
    assert.equal(persisted.generatedTest.patchSha256, receipt.generatedTest.patchSha256);

    const afterStatus = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
    assert.equal(afterStatus, beforeStatus, 'Main working tree must remain completely untouched');
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

test('Dashboard exposes /api/omega/policy and /api/omega/sre-autopatch routes cleanly', async () => {
  const server = createDashboardServer(0);
  if (!server.listening) {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  try {
    const { port } = server.address();
    const polRes = await fetch('http://127.0.0.1:' + port + '/api/omega/policy');
    assert.equal(polRes.status, 200);
    const pol = await polRes.json();
    assert.equal(pol.schemaVersion, 'nightwatch-policy-v1');

    const apRes = await fetch('http://127.0.0.1:' + port + '/api/omega/sre-autopatch');
    assert.equal(apRes.status, 200);
    const ap = await apRes.json();
    assert.equal(typeof ap, 'object');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});