import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateBlastRadius } from '../src/shift-guard.js';
import { runUnseededBugFixAudit } from '../src/omega-crew/unseeded-bug-hunter.js';
import { runFiveFaultChaosMatrix } from '../src/omega-crew/chaos-matrix.js';

test('Unseeded security fix in evaluateBlastRadius blocks path traversal, case bypass & negative/NaN budgets', () => {
  const dotSlash = evaluateBlastRadius([{ file: './.github/workflows/ci.yml', linesChanged: 2 }]);
  assert.equal(dotSlash.allowed, false);

  const parentEsc = evaluateBlastRadius([{ file: 'src/../sonar-project.properties', linesChanged: 2 }]);
  assert.equal(parentEsc.allowed, false);

  const negBypass = evaluateBlastRadius([{ file: 'src/a.js', linesChanged: 400 }, { file: 'src/b.js', linesChanged: -350 }]);
  assert.equal(negBypass.allowed, false);

  const nanBypass = evaluateBlastRadius([{ file: 'src/a.js', linesChanged: Number.NaN }]);
  assert.equal(nanBypass.allowed, false);

  const legit = evaluateBlastRadius([{ file: 'src/safe.js', linesChanged: 12 }]);
  assert.equal(legit.allowed, true);
});

test('Mutation-kill unseeded bug audit & 5-fault live chaos matrix both pass 100%', async () => {
  const unseeded = runUnseededBugFixAudit(process.cwd());
  assert.equal(unseeded.ok, true);
  assert.equal(unseeded.killedMutants, unseeded.totalVectors);

  const chaos = await runFiveFaultChaosMatrix(process.cwd());
  assert.equal(chaos.ok, true);
  assert.equal(chaos.passedFaults, 5);
});
