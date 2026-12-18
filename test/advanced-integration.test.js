import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { runLocalQualityGate } from '../src/local-gate.js';
import {
  validatePatchSafety,
  runWithSelfCorrection,
  runParallelPreflight,
  buildBranchPrProof,
  writeShiftProvenance
} from '../src/advanced-ops.js';

test('local quality gate passes valid JS workspace and catches syntax errors', () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'nw-local-gate-'));
  fs.mkdirSync(join(dir, 'src'), { recursive: true });
  try {
    fs.writeFileSync(join(dir, 'src', 'ok.js'), 'export const x = 1;\n', 'utf8');
    assert.equal(runLocalQualityGate(dir).qualityGate, 'LOCAL_GATE_OK');

    fs.writeFileSync(join(dir, 'src', 'bad.js'), 'export const x = (\n', 'utf8');
    const badGate = runLocalQualityGate(dir);
    if (badGate.qualityGate !== 'LOCAL_GATE_FAIL') {
      console.log('DEBUG badGate:', JSON.stringify(badGate), 'node:', process.version, 'execPath:', process.execPath, 'files:', fs.readdirSync(join(dir, 'src')));
    }
    assert.equal(badGate.qualityGate, 'LOCAL_GATE_FAIL');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('advanced ops: blast-radius guard, self-correction retry, parallel preflight, PR proof & SHA-256 provenance', async () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'nw-adv-'));
  try {
    const file = join(dir, 'sample.js');
    fs.writeFileSync(file, 'export const a = 1;\n', 'utf8');
    assert.equal(validatePatchSafety(file, 'export const a = 0;\n', 'export const a = 1;\n', 5).ok, true);
    assert.equal(validatePatchSafety(file, 'a\nb\nc\nd\ne\nf\n', '1\n2\n3\n4\n5\n6\n', 2).ok, false);

    const retryRes = await runWithSelfCorrection(
      async (feedback, attempt) => (attempt === 0 ? 'bad' : `fixed_after_${feedback}`),
      async (val) => (val.startsWith('fixed') ? { ok: true } : { ok: false, error: 'syntax_err' }),
      1
    );
    assert.equal(retryRes.ok, true);
    assert.equal(retryRes.attempts, 2);

    const pre = await runParallelPreflight({ targetDir: process.cwd(), runsDir: dir });
    assert.equal(pre.lockCheck.ok, true);

    const pr = buildBranchPrProof('javascript:S2871', 'src/strings.js');
    assert.match(pr.branch, /^nightwatch\/fix-javascript-S2871$/);
    assert.match(pr.prCmd, /gh pr create/);

    const prov = writeShiftProvenance(dir, { shiftId: 'test-1', gate: 'LOCAL_GATE_OK' });
    assert.equal(prov.sha256.length, 64);
    assert.equal(fs.existsSync(prov.outPath), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
