import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runPracticalSreBacklog } from '../src/omega-crew/practical-sre-backlog.js';
import { OmegaCrewMemory, persistSharedHumanDirective } from '../src/omega-crew/memory.js';
import { runOrResumeCycleWorkflow } from '../src/omega-crew/workflow.js';
import { runNightwatchOmegaGraph } from '../src/omega-native-engine.js';

test('Overnight SRE Backlog Engine detects untested exports, S3776 complexity drift, supply-chain pins & TODOs on any repo', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-sre-backlog-'));
  try {
    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'test'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({
      name: 'sample-target',
      dependencies: { 'loose-pkg': '*' }
    }, null, 2), 'utf8');
    fs.writeFileSync(path.join(tmp, 'src', 'billing.js'), [
      '// TODO: refactor tax tiers',
      'export function testedHelper(x) { return x + 1; }',
      'export function untestedRiskyEngine(a, b, c, d) {',
      '  if (a > 0) {',
      '    if (b > 0) {',
      '      if (c > 0 && d > 0) { return 1; }',
      '      else if (c < 0 || d < 0) { return 2; }',
      '    }',
      '    for (let i = 0; i < a; i += 1) {',
      '      if (i > 2 && b > 1) { return i; }',
      '    }',
      '  }',
      '  return 0;',
      '}',
      ''
    ].join('\n'), 'utf8');
    fs.writeFileSync(path.join(tmp, 'test', 'billing.test.js'), "import { testedHelper } from '../src/billing.js';\n", 'utf8');

    const report = runPracticalSreBacklog(tmp);
    assert.equal(report.totalExports, 2);
    assert.equal(report.exportCoveragePct, 50);
    assert.equal(report.untestedExportsCount, 1);
    assert.equal(report.topUntestedExports[0].symbol, 'untestedRiskyEngine');
    assert.ok(report.topUntestedExports[0].scaffold.includes("import { untestedRiskyEngine }"));
    assert.ok(report.complexityWarningsCount >= 1);
    assert.equal(report.todoDebtCount, 1);
    assert.equal(report.supplyChain.ok, false);
    assert.ok(report.supplyChain.findings.some((f) => f.code === 'UNPINNED_DEPENDENCY'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Human REJECT directive causally propagates through OmegaCrewMemory -> buildReconciliationPrompt -> TirionFixer env', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-causal-steer-'));
  try {
    persistSharedHumanDirective(tmp, {
      targetFile: 'src/hot-target.js',
      decision: 'REJECT',
      rule: 'human:morning-broadsheet',
      summary: 'Do not rewrite auth middleware without human signoff'
    });

    const mem = new OmegaCrewMemory(path.join(tmp, 'omega-mem.json'));
    let capturedEnv = null;
    const wf = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId: 'causal-steer-c1',
      targetRepo: tmp,
      runLiveRepair: true,
      crewMemory: mem,
      workflowStorePath: path.join(tmp, 'wf.json'),
      adapters: {
        pollLiveSonar: async () => ({ ok: true, gate: 'OK', openIssues: 0, durationMs: 1 }),
        inspectTargetRepo: (d) => ({ ok: true, targetRepo: d, dirtyFiles: 0, durationMs: 1 }),
        runHotspotRadarScan: () => ({ ok: true, hotspotCount: 1, topHotspots: [], topFile: 'src/hot-target.js' }),
        runTirionRepoProfile: () => ({ available: true, ok: true, status: 'ok' }),
        runPracticalSreBacklog: () => ({ filesScanned: 1, exportCoveragePct: 100, untestedExportsCount: 0, complexityWarningsCount: 0, todoDebtCount: 0, supplyChain: { ok: true, findings: [] } }),
        runNodeScript: async (_script, _timeout, extraEnv) => {
          if (extraEnv && extraEnv.NIGHTWATCH_RECONCILIATION_BRIEF) capturedEnv = extraEnv;
          return { ok: true, status: 0, durationMs: 1, summary: 'ok' };
        },
        runTirionSecretsGate: () => ({ available: true, ok: true, outcome: 'clean', findingsCount: 0 }),
        runInvariantFuzzGate: () => ({ ok: true, normalizeOk: true, sortOk: true, casesTested: 10 }),
        runShadowCanaryGate: () => ({ ok: true, passed: true, matched: 4, total: 4, mutationDetected: false })
      }
    });

    assert.equal(wf.status, 'succeeded');
    assert.ok(capturedEnv, 'Expected tirion_fixer to forward causal reconciliation env to repair runner');
    assert.ok(capturedEnv.NIGHTWATCH_AVOIDED_LESSONS.includes('HUMAN_REJECT:src/hot-target.js'));
    assert.ok(capturedEnv.NIGHTWATCH_RECONCILIATION_BRIEF.length > 20);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('runNightwatchOmegaGraph accepts causal reconciliationBrief and avoidedLessons cleanly', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-graph-causal-'));
  try {
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'ok', type: 'module' }), 'utf8');
    fs.writeFileSync(path.join(tmp, 'ok.test.js'), "import test from 'node:test'; test('ok', () => {});\n", 'utf8');
    const res = await runNightwatchOmegaGraph({
      shiftId: 'causal-check',
      repoDir: tmp,
      testCmd: `"${process.execPath}" --test ok.test.js`,
      dryRun: true,
      reconciliationBrief: 'Avoid touching auth middleware',
      avoidedLessons: ['HUMAN_REJECT:src/auth.js']
    });
    assert.equal(res.ok, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
