import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildNightwatchSarifReport,
  collectSonarDeepMetrics,
  verifyCommittedSonarDeepReceipts
} from '../src/omega-crew/sonar-deep-telemetry.js';

const repoRoot = process.cwd();
if (process.env.NIGHTWATCH_CLEAN_ROOM === '1') {
  const v = verifyCommittedSonarDeepReceipts(repoRoot);
  if (!v.ok) {
    console.error(JSON.stringify(v, null, 2));
    process.exit(1);
  }
  console.log('SONAR_DEEP_VERIFIED:', JSON.stringify({
    ok: v.ok,
    ratings: v.metrics?.ratings,
    sarifValid: v.sarifValid,
    sarifRules: v.sarifRulesCount
  }));
  process.exit(0);
}

const metrics = await collectSonarDeepMetrics(repoRoot, { live: true });
if (!metrics.ok) {
  console.error(JSON.stringify(metrics, null, 2));
  process.exit(1);
}
const unseeded = fs.existsSync('docs/UNSEEDED_FIX_PROOF.json')
  ? JSON.parse(fs.readFileSync('docs/UNSEEDED_FIX_PROOF.json', 'utf8'))
  : null;
const tirion = fs.existsSync('docs/SONAR_MCP_ANTICHEAT_PROOF.json')
  ? JSON.parse(fs.readFileSync('docs/SONAR_MCP_ANTICHEAT_PROOF.json', 'utf8'))
  : null;
const sarif = buildNightwatchSarifReport({ sonarMetrics: metrics, unseededProof: unseeded, tirionProof: tirion });

const mRaw = JSON.stringify(metrics, null, 2) + '\n';
fs.writeFileSync(path.resolve('docs/SONAR_DEEP_METRICS.json'), mRaw, 'utf8');
fs.writeFileSync(
  path.resolve('docs/SONAR_DEEP_METRICS.sha256'),
  crypto.createHash('sha256').update(mRaw).digest('hex') + '  docs/SONAR_DEEP_METRICS.json\n',
  'utf8'
);

const sRaw = JSON.stringify(sarif, null, 2) + '\n';
fs.writeFileSync(path.resolve('docs/NIGHTWATCH_REPORT.sarif'), sRaw, 'utf8');
fs.writeFileSync(
  path.resolve('docs/NIGHTWATCH_REPORT.sarif.sha256'),
  crypto.createHash('sha256').update(sRaw).digest('hex') + '  docs/NIGHTWATCH_REPORT.sarif\n',
  'utf8'
);
console.log('SONAR_DEEP_SEALED:', JSON.stringify({
  ok: metrics.ok,
  ratings: metrics.ratings,
  ncloc: metrics.counts?.ncloc,
  sarifVersion: sarif.version
}));