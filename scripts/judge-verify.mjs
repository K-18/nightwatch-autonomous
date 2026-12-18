import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fetchLiveSonarGate } from '../src/sonar-live-gate.js';
import { scanWorkspaceIssues } from '../src/multi-file-scanner.js';

function resolveGitBin() {
  if (process.platform === 'win32') {
    const candidates = [
      'C:\\Program Files\\Git\\cmd\\git.exe',
      'C:\\Program Files\\Git\\mingw64\\bin\\git.exe'
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
  }
  return '/usr/bin/git';
}

function getGitRefs() {
  const env = process.platform === 'win32'
    ? {
        PATH: 'C:\\Program Files\\Git\\cmd;C:\\Windows\\System32',
        SystemRoot: process.env.SystemRoot || 'C:\\Windows',
        COMSPEC: process.env.COMSPEC || 'C:\\Windows\\System32\\cmd.exe'
      }
    : { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: process.env.HOME || '/tmp' };

  return execFileSync(resolveGitBin(), ['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], {
    encoding: 'utf8',
    env
  });
}

async function main() {
  console.log('=== NightWatch Hackathon Judge Verification ===');
  const checks = [];

  checks.push({ name: '.env.example present', ok: fs.existsSync('.env.example') });
  checks.push({ name: 'src/handover-pro.js present', ok: fs.existsSync('src/handover-pro.js') });
  checks.push({ name: 'src/multi-file-scanner.js present', ok: fs.existsSync('src/multi-file-scanner.js') });

  const issues = scanWorkspaceIssues('sample-workspace');
  checks.push({ name: `Multi-file scanner (${issues.length} issues detected)`, ok: issues.length >= 1 });

  let branchOk = false;
  try {
    const refs = getGitRefs();
    branchOk = refs.includes('nightwatch/fix-javascript-S2871') || refs.includes('nightwatch/fix-javascript-S2871-demo');
  } catch {
    branchOk = false;
  }
  checks.push({ name: 'Demo/fix git branch ref exists', ok: branchOk });

  const gate = await fetchLiveSonarGate();
  checks.push({
    name: `Sonar Quality Gate reachable (${gate.status} via ${gate.source})`,
    ok: ['OK', 'ERROR', 'WARN', 'LOCAL_GATE_OK'].includes(gate.status)
  });
  if (Array.isArray(gate.failedConditions) && gate.failedConditions.length > 0) {
    console.log('Sonar failing/warning conditions:', JSON.stringify(gate.failedConditions));
  }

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
