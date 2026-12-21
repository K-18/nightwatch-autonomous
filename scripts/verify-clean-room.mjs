import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolveGitBin } from '../src/omega-crew/worktree-hygiene.js';

function buildSanitizedJudgeEnv() {
  const clean = {};
  const allow = ['PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'ComSpec', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'NODE_ENV'];
  for (const key of allow) {
    if (process.env[key]) clean[key] = process.env[key];
  }
  clean.NIGHTWATCH_CLEAN_ROOM = '1';
  return clean;
}

function runStep(label, args, cwd, env) {
  const t0 = Date.now();
  const res = spawnSync(process.execPath, args, { cwd, env, encoding: 'utf8', timeout: 240000 });
  const ms = Date.now() - t0;
  if (res.status !== 0) {
    throw new Error(`[CLEAN-ROOM FAIL] ${label} (exit=${res.status}, ${ms}ms)\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  }
  console.log(`[CLEAN-ROOM PASS] ${label} (${ms}ms)`);
}

const gitBin = resolveGitBin();
if (!gitBin) {
  throw new Error('Git binary not found in standard locations');
}

const repoRoot = process.cwd();
const tmpRoot = path.join(os.tmpdir(), 'nw-cleanroom-' + Date.now());
fs.mkdirSync(tmpRoot, { recursive: true });
const cloneDir = path.join(tmpRoot, 'repo');
const dstModules = path.join(cloneDir, 'node_modules');

try {
  execFileSync(gitBin, ['clone', '--depth', '1', '--no-hardlinks', repoRoot, cloneDir], {
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60000
  });

  const srcModules = path.join(repoRoot, 'node_modules');
  if (fs.existsSync(srcModules) && !fs.existsSync(dstModules)) {
    fs.symlinkSync(srcModules, dstModules, process.platform === 'win32' ? 'junction' : 'dir');
  }

  const judgeEnv = buildSanitizedJudgeEnv();
  runStep('verify:sonar', ['scripts/verify-sonar-proof.mjs'], cloneDir, judgeEnv);
  runStep('verify:omega', ['scripts/verify-omega-proof.mjs'], cloneDir, judgeEnv);
  runStep('verify:tirion', ['scripts/verify-tirion-proof.mjs'], cloneDir, judgeEnv);
  runStep('verify:merkle', ['scripts/verify-evidence-bundle.mjs'], cloneDir, judgeEnv);
  runStep('verify:arch', ['scripts/audit-architecture-graph.mjs'], cloneDir, judgeEnv);
  runStep('verify:anticheat', ['scripts/verify-sonar-mcp-anticheat.mjs'], cloneDir, judgeEnv);
  runStep('verify:governor', ['scripts/verify-overkill-governor.mjs'], cloneDir, judgeEnv);
  runStep('verify:unseeded', ['scripts/verify-unseeded-fix.mjs'], cloneDir, judgeEnv);
  runStep('verify:chaos', ['scripts/verify-chaos-matrix.mjs'], cloneDir, judgeEnv);
  runStep('verify:sonar-deep', ['scripts/verify-sonar-deep.mjs'], cloneDir, judgeEnv);
  runStep('verify:tirion-deep', ['scripts/verify-tirion-deep.mjs'], cloneDir, judgeEnv);
  runStep('verify:tri-engine', ['scripts/verify-tri-engine-binding.mjs'], cloneDir, judgeEnv);
  runStep('verify:integrations', ['scripts/verify-integrations.mjs'], cloneDir, judgeEnv);
  runStep('tri-sponsor kernel unit suite (zero .env)', [
    '--test',
    'test/tirion-native-gates.test.js',
    'test/omega-traject-proof.test.js',
    'test/omega-promotion-ledger.test.js',
    'test/self-healer-immune.test.js',
    'test/morning-comic-and-patrol.test.js',
    'test/shift-timeline.test.js',
    'test/omega-conditional-routing.test.js',
    'test/god-level-4track.test.js',
    'test/deep-loopholes-sre.test.js',
    'test/six-hour-runtime-hardening.test.js'
  ], cloneDir, judgeEnv);
  runStep('pull-the-plug (zero .env)', ['scripts/verify-pull-the-plug.mjs'], cloneDir, judgeEnv);

  console.log('PASS: Stage 03 Clean-Room Judge Proof verified with zero API keys / zero .env!');
} finally {
  if (fs.existsSync(dstModules)) {
    try {
      fs.unlinkSync(dstModules);
    } catch {
      // Fall through to recursive cleanup if unlink is unsupported.
    }
  }
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
