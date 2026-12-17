import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createNightWatchMemory } from '../src/memory.js';
import {
  writeTargetedRegressionTest,
  racePatchCandidates,
  runBranchIsolatedSelfHeal
} from '../src/patcher.js';

describe('Patcher Counterfactual Racing & Branch-Isolated Self-Healing', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'nw-patcher-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('writes a regression test first and races surgical vs modular candidates using memory', async () => {
    const reg = writeTargetedRegressionTest({
      workspaceDir: tempDir,
      issue: { component: 'src/calc.js', rule: 'javascript:S3776', message: 'Reduce cognitive complexity' }
    });
    assert.equal(existsSync(reg.testFilePath), true);
    assert.match(readFileSync(reg.testFilePath, 'utf8'), /Regression \(javascript_S3776\)/);

    const mem = createNightWatchMemory({ stateDir: tempDir });
    await mem.recordPatchFailure({
      file: 'src/calc.js',
      ruleId: 'javascript:S3776',
      failedApproach: 'inline nested ternary chain',
      reason: 'increased complexity further'
    });

    const race = await racePatchCandidates({
      issue: { component: 'src/calc.js', rule: 'javascript:S3776' },
      memory: mem,
      candidates: [
        { id: 'candidate-a', strategy: 'surgical-fix', approach: 'guard clause' },
        { id: 'candidate-b', strategy: 'modular-refactor', approach: 'extract helper' }
      ],
      evaluateCandidate: async (cand) => ({
        testsPassed: true,
        sonarIssuesResolved: 1,
        complexityDelta: cand.id === 'candidate-b' ? -2 : -1,
        diffLines: cand.id === 'candidate-b' ? 18 : 8
      })
    });

    assert.equal(race.avoidanceUsed, true);
    assert.ok(race.winner);
    assert.equal(race.candidates.length, 2);
  });

  it('enforces a 2-attempt cap on self-healing and blocks protected core files', async () => {
    const mem = createNightWatchMemory({ stateDir: tempDir });

    const protectedRes = await runBranchIsolatedSelfHeal({
      errorSignature: 'WAL_CORRUPT',
      filePath: join(tempDir, 'src', 'wal.js'),
      hostRepoDir: tempDir,
      memory: mem
    });
    assert.equal(protectedRes.healed, false);
    assert.equal(protectedRes.status, 'PROTECTED_CORE_FILE');

    const r1 = await runBranchIsolatedSelfHeal({
      errorSignature: 'ERR_PARSE',
      filePath: join(tempDir, 'src', 'formatter.js'),
      errorMessage: 'Unexpected token',
      hostRepoDir: tempDir,
      memory: mem,
      attemptFn: async () => ({ healed: false, approach: 'attempt-1', reason: 'still failed' })
    });
    assert.equal(r1.attemptsUsed, 1);
    assert.match(r1.branchName, /^nightwatch\/heal-/);

    const r2 = await runBranchIsolatedSelfHeal({
      errorSignature: 'ERR_PARSE',
      filePath: join(tempDir, 'src', 'formatter.js'),
      errorMessage: 'Unexpected token',
      hostRepoDir: tempDir,
      memory: mem,
      attemptFn: async () => ({ healed: false, approach: 'attempt-2', reason: 'still failed' })
    });
    assert.equal(r2.attemptsUsed, 2);

    const r3 = await runBranchIsolatedSelfHeal({
      errorSignature: 'ERR_PARSE',
      filePath: join(tempDir, 'src', 'formatter.js'),
      errorMessage: 'Unexpected token',
      hostRepoDir: tempDir,
      memory: mem,
      attemptFn: async () => ({ healed: true })
    });
    assert.equal(r3.healed, false);
    assert.equal(r3.status, 'MAX_ATTEMPTS_EXCEEDED');
  });
});
