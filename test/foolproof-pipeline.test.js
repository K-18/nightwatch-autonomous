import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  classifyFailureKind,
  selectTargetedTests,
  computeRiskAssessment,
  runFoolproofShiftStep
} from '../src/foolproof-pipeline.js';
import { computeFileDigest } from '../src/memory-hygiene.js';

describe('Foolproof Integrated Pipeline', () => {
  it('classifies failure kinds accurately and selects targeted test files', () => {
    assert.equal(classifyFailureKind('RESOURCE_EXHAUSTED: quota exceeded'), 'QUOTA_EXHAUSTED');
    assert.equal(classifyFailureKind('WALL_CLOCK_TIMEOUT'), 'TIMEOUT');
    assert.equal(classifyFailureKind('Protected path touched: src/wal.js'), 'GUARD_BLOCKED');

    const tempDir = mkdtempSync(join(tmpdir(), 'nw-fp-'));
    try {
      mkdirSync(join(tempDir, 'src'), { recursive: true });
      mkdirSync(join(tempDir, 'test'), { recursive: true });
      writeFileSync(join(tempDir, 'src', 'parser.js'), 'export const p = 1;\n', 'utf8');
      writeFileSync(join(tempDir, 'test', 'parser.test.js'), 'test("p", () => {});\n', 'utf8');
      writeFileSync(join(tempDir, 'test', 'other.test.js'), 'test("o", () => {});\n', 'utf8');

      const selected = selectTargetedTests(tempDir, ['src/parser.js']);
      assert.deepEqual(selected, ['test/parser.test.js']);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('computes risk verdicts and runs a full foolproof step with memory hygiene and manifest', async () => {
    const highRisk = computeRiskAssessment({
      graphImpact: { fanIn: 4, transitiveDependents: ['a.js', 'b.js'] },
      diffLines: 50,
      budgetResult: { withinBudget: true, violations: [] }
    });
    assert.equal(highRisk.verdict, 'HUMAN_REVIEW');

    const tempDir = mkdtempSync(join(tmpdir(), 'nw-fp-run-'));
    try {
      mkdirSync(join(tempDir, 'src'), { recursive: true });
      const content = 'export const clean = (x) => String(x ?? "");\n';
      writeFileSync(join(tempDir, 'src', 'strings.js'), content, 'utf8');
      const digest = computeFileDigest(content);

      const out = await runFoolproofShiftStep({
        argv: ['--dry-run', '--max-tasks', '2'],
        rootDir: tempDir,
        workspaceDir: tempDir,
        targetFile: 'src/strings.js',
        diffText: '+ export const clean = (x) => String(x ?? "").trim();',
        diffLines: 3,
        currentFileDigests: { 'src/strings.js': digest },
        memories: [
          { id: 'fresh', file: 'src/strings.js', fileDigest: digest, confidence: 0.9, createdAt: new Date().toISOString() },
          { id: 'stale', file: 'src/strings.js', fileDigest: 'bad_digest', confidence: 0.9, createdAt: new Date().toISOString() }
        ]
      });

      assert.equal(out.status, 'COMPLETED');
      assert.equal(out.activeMemories.length, 1);
      assert.equal(out.prunedMemories.length, 1);
      assert.ok(out.manifest.digest);
      assert.equal(out.manifest.dryRun, true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('triggers safe rollback on timeout without touching unrelated repo state', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nw-fp-to-'));
    try {
      mkdirSync(join(tempDir, 'src'), { recursive: true });
      writeFileSync(join(tempDir, 'src', 'slow.js'), 'export const s = 1;\n', 'utf8');

      let rolledBack = false;
      const out = await runFoolproofShiftStep({
        rootDir: tempDir,
        workspaceDir: tempDir,
        targetFile: 'src/slow.js',
        timeoutMs: 20,
        executePatchFn: () => new Promise((r) => setTimeout(r, 250)),
        rollbackFn: async () => {
          rolledBack = true;
          return { rolledBack: true };
        }
      });

      assert.equal(out.status, 'ROLLED_BACK');
      assert.equal(out.failureKind, 'TIMEOUT');
      assert.equal(rolledBack, true);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
