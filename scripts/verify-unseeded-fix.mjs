import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runUnseededBugFixAudit } from '../src/omega-crew/unseeded-bug-hunter.js';

const result = await runUnseededBugFixAudit(process.cwd());
if (!result.ok) {
  console.error('[FAIL] UNSEEDED_FIX_PROOF:', JSON.stringify(result, null, 2));
  process.exit(1);
}
if (process.env.NIGHTWATCH_CLEAN_ROOM !== '1') {
  const outPath = path.resolve('docs/UNSEEDED_FIX_PROOF.json');
  const raw = JSON.stringify(result, null, 2) + '\n';
  fs.writeFileSync(outPath, raw, 'utf8');
  const digest = crypto.createHash('sha256').update(raw).digest('hex');
  fs.writeFileSync(path.resolve('docs/UNSEEDED_FIX_PROOF.sha256'), digest + '  docs/UNSEEDED_FIX_PROOF.json\n', 'utf8');
}
console.log('UNSEEDED_FIX_PROOF:', JSON.stringify({ ok: result.ok, summary: result.killedMutants ?? result.passedFaults }));
