import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runFiveFaultChaosMatrix } from '../src/omega-crew/chaos-matrix.js';

const result = await runFiveFaultChaosMatrix(process.cwd());
if (!result.ok) {
  console.error('[FAIL] CHAOS_MATRIX_PROOF:', JSON.stringify(result, null, 2));
  process.exit(1);
}
if (process.env.NIGHTWATCH_CLEAN_ROOM !== '1') {
  const outPath = path.resolve('docs/CHAOS_MATRIX_PROOF.json');
  const raw = JSON.stringify(result, null, 2) + '\n';
  fs.writeFileSync(outPath, raw, 'utf8');
  const digest = crypto.createHash('sha256').update(raw).digest('hex');
  fs.writeFileSync(path.resolve('docs/CHAOS_MATRIX_PROOF.sha256'), digest + '  docs/CHAOS_MATRIX_PROOF.json\n', 'utf8');
}
console.log('CHAOS_MATRIX_PROOF:', JSON.stringify({ ok: result.ok, summary: result.killedMutants ?? result.passedFaults }));
