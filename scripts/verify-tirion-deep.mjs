import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { runTirionDeepSuite } from '../src/omega-crew/tirion-deep-suite.js';

const res = runTirionDeepSuite(process.cwd());
if (!res.ok) {
  console.error(JSON.stringify(res, null, 2));
  process.exit(1);
}
if (process.env.NIGHTWATCH_CLEAN_ROOM !== '1') {
  const raw = JSON.stringify(res, null, 2) + '\n';
  fs.writeFileSync(path.resolve('docs/TIRION_DEEP_INTEGRATION_PROOF.json'), raw, 'utf8');
  fs.writeFileSync(
    path.resolve('docs/TIRION_DEEP_INTEGRATION_PROOF.sha256'),
    crypto.createHash('sha256').update(raw).digest('hex') + '  docs/TIRION_DEEP_INTEGRATION_PROOF.json\n',
    'utf8'
  );
}
console.log('TIRION_DEEP_PROOF:', JSON.stringify({
  ok: res.ok,
  prompts: res.contracts.promptTemplatesCount,
  vortex: res.vortex?.connectionName || 'configured'
}));