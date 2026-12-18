import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fetchLiveSonarGate } from '../src/sonar-live-gate.js';
import { scanWorkspaceIssues } from '../src/multi-file-scanner.js';

async function main() {
  console.log('=== NightWatch Hackathon Judge Verification ===');
  const checks = [];

  checks.push({ name: '.env.example present', ok: fs.existsSync('.env.example') });
  const issues = scanWorkspaceIssues('sample-workspace');
  checks.push({ name: `Multi-file scanner (${issues.length} issues detected)`, ok: issues.length >= 2 });

  const gate = await fetchLiveSonarGate();
  checks.push({ name: `Sonar Quality Gate (${gate.status} via ${gate.source})`, ok: gate.status === 'OK' || gate.status === 'LOCAL_GATE_OK' });

  execFileSync(process.execPath, ['--test', 'test/vertical-upgrades.test.js', 'test/sonar-live-gate.test.js'], { stdio: 'inherit' });
  checks.push({ name: 'Rubric vertical & Sonar gate unit tests', ok: true });

  for (const c of checks) {
    console.log(`${c.ok ? '[PASS]' : '[FAIL]'} ${c.name}`);
  }
  if (checks.some((c) => !c.ok)) {
    process.exitCode = 1;
  }
}

await main();
