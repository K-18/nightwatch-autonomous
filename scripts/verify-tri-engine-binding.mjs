import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildOmegaTriEngineBinding,
  exportRealShiftCycleFeed
} from '../src/omega-crew/omega-deep-reinforcement.js';

const res = buildOmegaTriEngineBinding(process.cwd());
const feed = exportRealShiftCycleFeed(process.cwd());
if (!res.ok || feed.totalCycles < 25) {
  console.error(JSON.stringify({ res, totalCycles: feed.totalCycles }, null, 2));
  process.exit(1);
}
if (process.env.NIGHTWATCH_CLEAN_ROOM !== '1') {
  const raw = JSON.stringify(res, null, 2) + '\n';
  fs.writeFileSync(path.resolve('docs/OMEGA_TRI_ENGINE_BINDING.json'), raw, 'utf8');
  fs.writeFileSync(
    path.resolve('docs/OMEGA_TRI_ENGINE_BINDING.sha256'),
    crypto.createHash('sha256').update(raw).digest('hex') + '  docs/OMEGA_TRI_ENGINE_BINDING.json\n',
    'utf8'
  );
  fs.writeFileSync(path.resolve('docs/SHIFT_CYCLE_FEED.json'), JSON.stringify(feed, null, 2) + '\n', 'utf8');
}
console.log('OMEGA_TRI_ENGINE_BINDING:', JSON.stringify({
  ok: res.ok,
  bindingSha: res.triEngineBindingSha256.slice(0, 16),
  realCyclesExported: feed.totalCycles
}));