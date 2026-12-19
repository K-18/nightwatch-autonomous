import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runNightwatchOmegaGraph } from '../src/omega-native-engine.js';

function loadDotEnvIfPresent(cwd) {
  const envPath = path.join(cwd, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    if (key && val && !process.env[key]) process.env[key] = val;
  }
}

function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  const found = candidates.find((b) => fs.existsSync(b));
  if (!found) throw new Error('Fixed git binary not found in standard system directories');
  return found;
}

const GIT = resolveGitBin();
const git = (cwd, args) => execFileSync(GIT, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function seedIncidentFiles(wtDir) {
  fs.writeFileSync(path.join(wtDir, 'src/shift-metrics.js'), [
    'export function sortLatencies(msList) {',
    '  return [...msList].sort();',
    '}',
    '',
    'export function medianLatency(msList) {',
    '  if (!msList.length) return 0;',
    '  const ordered = sortLatencies(msList);',
    '  return ordered[Math.floor(ordered.length / 2)];',
    '}',
    ''
  ].join('\n'), 'utf8');

  fs.writeFileSync(path.join(wtDir, 'test/shift-metrics.test.js'), [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    "import { sortLatencies, medianLatency } from '../src/shift-metrics.js';",
    '',
    "test('sortLatencies and medianLatency sort numerically', () => {",
    '  assert.deepEqual(sortLatencies([120, 25, 8]), [8, 25, 120]);',
    '  assert.equal(medianLatency([120, 25, 8]), 25);',
    '});',
    ''
  ].join('\n'), 'utf8');
}

async function openPullRequest({ token, baseBranch, fixBranch, graph }) {
  const compareUrl = `https://github.com/K-18/nightwatch-autonomous/compare/${baseBranch}...${encodeURIComponent(fixBranch)}?expand=1`;
  if (!token) return { prUrl: null, prNumber: null, status: 'PUSHED_COMPARE_READY', compareUrl };

  const provider = graph.state?.diagnosis?.provider || 'tirion-cli';
  const model = graph.state?.diagnosis?.model || 'google-2/gemini-3.5-flash-lite';
  const body = [
    '## Nightwatch Autonomous — Verified Live Code-Fix PR',
    '',
    `- **Orchestrator:** Future AGI Omega v1.5.0 (\`${graph.runtime?.providerId || 'omega'}\`)`,
    `- **Synthesis Engine:** \`${provider}\` (\`${model}\`), \`usedLiveLLM=${Boolean(graph.state?.diagnosis?.usedLiveLLM)}\``,
    `- **Target Defect:** \`src/shift-metrics.js\` (lexicographic \`.sort()\` causing wrong median latency)`,
    `- **Verification Gate:** Isolated \`git worktree\` + passing \`node --test test/shift-metrics.test.js\``,
    `- **SHA-256 Graph Receipt:** \`${graph.sha256}\``
  ].join('\n');

  const res = await fetch('https://api.github.com/repos/K-18/nightwatch-autonomous/pulls', {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'nightwatch-autonomous',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      title: `fix(tirion): autonomous live repair of src/shift-metrics.js (${provider})`,
      head: fixBranch,
      base: baseBranch,
      body
    })
  });
  if (!res.ok) return { prUrl: null, prNumber: null, status: `API_HTTP_${res.status}`, compareUrl };
  const data = await res.json();
  return { prUrl: data.html_url, prNumber: data.number, status: 'PR_OPENED_VIA_API', compareUrl };
}

function writeSignedProof(repoDir, payload) {
  const jsonPath = path.join(repoDir, 'docs', 'LIVE_CODEFIX_PR_PROOF.json');
  const shaPath = path.join(repoDir, 'docs', 'LIVE_CODEFIX_PR_PROOF.sha256');
  const serialized = JSON.stringify(payload, null, 2) + '\n';
  const digest = crypto.createHash('sha256').update(serialized).digest('hex');
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
  fs.writeFileSync(jsonPath, serialized, 'utf8');
  fs.writeFileSync(shaPath, `${digest}  docs/LIVE_CODEFIX_PR_PROOF.json\n`, 'utf8');
  return digest;
}

const repoDir = process.cwd();
loadDotEnvIfPresent(repoDir);

const tag = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
const baseBranch = `nightwatch/incident-base-${tag}`;
const fixBranch = `nightwatch/tirion-codefix-${tag}`;
const wtDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-codefix-pr-'));

try {
  git(repoDir, ['worktree', 'add', '-b', baseBranch, wtDir, 'HEAD']);
  seedIncidentFiles(wtDir);
  git(wtDir, ['add', 'src/shift-metrics.js', 'test/shift-metrics.test.js']);
  git(wtDir, ['commit', '-m', 'chore(incident): seed numeric latency sorting defect for live PR verification']);
  git(wtDir, ['push', '-u', 'origin', baseBranch]);

  const graph = await runNightwatchOmegaGraph({
    shiftId: `live-pr-${tag}`,
    repoDir: wtDir,
    testCmd: `"${process.execPath}" --test test/shift-metrics.test.js`,
    branchName: fixBranch,
    dryRun: false,
    maxRepairTurns: 2
  });

  if (!graph.ok || !graph.state?.patch?.ok) {
    throw new Error(`Omega->Tirion live code-fix failed: ${JSON.stringify(graph.trace)}`);
  }

  const actualBranch = graph.state.patch.branchName;
  git(repoDir, ['push', '-u', 'origin', actualBranch]);

  const pr = await openPullRequest({
    token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '',
    baseBranch,
    fixBranch: actualBranch,
    graph
  });

  const proof = {
    generatedAt: new Date().toISOString(),
    ok: true,
    usedLiveLLM: Boolean(graph.state?.diagnosis?.usedLiveLLM),
    provider: graph.state?.diagnosis?.provider || 'tirion-cli',
    model: graph.state?.diagnosis?.model || 'unknown',
    baseBranch,
    fixBranch: actualBranch,
    commitSha: graph.state.patch.commitSha,
    touchedFiles: graph.state.patch.touchedFiles,
    prStatus: pr.status,
    prNumber: pr.prNumber,
    prUrl: pr.prUrl,
    compareUrl: pr.compareUrl,
    graphSha256: graph.sha256
  };
  const proofSha256 = writeSignedProof(repoDir, proof);
  console.log(JSON.stringify({ ...proof, proofSha256 }, null, 2));
} finally {
  try {
    git(repoDir, ['worktree', 'remove', '--force', wtDir]);
  } catch {
    fs.rmSync(wtDir, { recursive: true, force: true });
  }
}