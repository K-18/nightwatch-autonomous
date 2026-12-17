import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runFlakeDetector, runAutomatedGitBisect } from '../src/triage.js';
import { analyzeBlastRadiusFromGraph } from '../src/dep-graph.js';
import { runWithWallClockTimeout } from '../src/timeout-guard.js';
import { runSentinelCheck } from '../src/sentinel.js';
import { runTirionBridge } from '../src/tirion-bridge.js';

describe('Triage, Dependency Graph, Wall-Clock Timeout, Sentinel & Tirion Bridge', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'nw-ext-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('quarantines intermittent tests as FLAKY_TEST across up to 3 attempts', async () => {
    let calls = 0;
    const res = await runFlakeDetector({
      testId: 'test/sample.test.js',
      runOnce: async () => {
        calls += 1;
        if (calls === 1) throw new Error('transient race');
      }
    });
    assert.equal(res.status, 'FLAKY_TEST');
    assert.equal(res.quarantined, true);
    assert.equal(calls, 3);
  });

  it('supports automated git bisect invocation and cleanup', () => {
    const commands = [];
    const fakeExec = (_cmd, args) => {
      commands.push(args.join(' '));
      if (args[0] === 'bisect' && args[1] === 'run') {
        return 'abc1234567 is the first bad commit';
      }
      return '';
    };
    const res = runAutomatedGitBisect({
      repoDir: tempDir,
      goodRef: 'v1.0.0',
      badRef: 'HEAD',
      testCommand: 'node --test',
      execFn: fakeExec
    });
    assert.equal(res.ok, true);
    assert.equal(res.culpritSha, 'abc1234567');
    assert.ok(commands.some((c) => c.startsWith('bisect reset')));
  });

  it('computes import fan-in/fan-out and flags high-fan-in files for HUMAN_REVIEW', () => {
    mkdirSync(join(tempDir, 'src'), { recursive: true });
    writeFileSync(join(tempDir, 'src', 'core.js'), 'export const x = 1;\n', 'utf8');
    for (let i = 1; i <= 3; i += 1) {
      writeFileSync(join(tempDir, 'src', `mod${i}.js`), 'import { x } from "./core.js";\nexport const y = x;\n', 'utf8');
    }
    const impact = analyzeBlastRadiusFromGraph(tempDir, 'src/core.js', { maxFanIn: 3 });
    assert.equal(impact.fanIn, 3);
    assert.equal(impact.requiresHumanReview, true);
  });

  it('aborts hung tasks on wall-clock timeout and runs sentinel + tirion bridge', async () => {
    const hung = await runWithWallClockTimeout(
      () => new Promise((resolve) => setTimeout(resolve, 500)),
      { timeoutMs: 25, label: 'hung-task' }
    );
    assert.equal(hung.timedOut, true);
    assert.equal(hung.code, 'WALL_CLOCK_TIMEOUT');

    const sentinel = await runSentinelCheck({
      rootDir: tempDir,
      targetFile: 'src/util.js'
    });
    assert.equal(sentinel.flakeReport.status, 'PASSED');

    const bridge = await runTirionBridge({
      workspaceDir: tempDir,
      issue: { component: 'src/util.js', rule: 'javascript:S2871', message: 'Normalize input' },
      candidates: [{ id: 'candidate-a', strategy: 'surgical-fix', approach: 'trim value' }],
      evaluateCandidate: async () => ({ testsPassed: true, sonarIssuesResolved: 1, complexityDelta: 0, diffLines: 4 })
    });
    assert.equal(bridge.timedOut, false);
    assert.ok(bridge.winner);
  });
});
