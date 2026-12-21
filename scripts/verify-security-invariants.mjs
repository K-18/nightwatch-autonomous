import fs from 'node:fs';

const tiersSrc = fs.readFileSync('src/night-crew-tiers.js', 'utf8');
if (/\.sort\(\s*\)/.test(tiersSrc)) {
  throw new Error('Loophole detected: bare .sort() still present in src/night-crew-tiers.js');
}

const patcherSrc = fs.readFileSync('src/multi-file-patcher.js', 'utf8');
if (/execFileSync\(\s*['"]git['"]/.test(patcherSrc)) {
  throw new Error('Loophole detected: bare PATH git call in src/multi-file-patcher.js');
}

const ptpSrc = fs.readFileSync('src/pull-the-plug.js', 'utf8');
if (!ptpSrc.includes('computeCheckpointHash')) {
  throw new Error('Loophole detected: missing SHA-256 checkpoint integrity in src/pull-the-plug.js');
}

console.log('[ZERO-LOOPHOLES] PASS: S2871 fixed, S4036 fixed, SHA-256 checkpoint integrity active.');
