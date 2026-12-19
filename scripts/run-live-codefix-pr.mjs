import { loadLocalEnv } from '../src/env-loader.js';
loadLocalEnv();
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runNightwatchOmegaGraph } from '../src/omega-native-engine.js';

function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  const found = candidates.find((b) => fs.existsSync(b));
  if (!found) throw new Error('Fixed git binary not found');
  return found;
}

const GIT = resolveGitBin();
const git = (cwd, args) => execFileSync(GIT, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const repoDir = process.cwd();
const tag = new Date().toISOString().replaceAll(/[:.]/g, '-');
const baseBranch = `nightwatch/incident-base-${tag}`;
const fixBranch = `nightwatch/tirion-codefix-${tag}`;
const wtDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-codefix-pr-'));

try {
  // 1. Create isolated incident base branch with a real numeric sort + latency metric bug
  git(repoDir, ['worktree', 'add', '-b', baseBranch, wtDir, 'HEAD']);

  fs.writeFileSync(path.join(wtDir, 'src/shift-metrics.js'), `export function sortLatencies(msList) {
  return [...msList].sort();
}

export function medianLatency(msList) {
  if (!msList.length) return 0;
  const ordered = sortLatencies(msList);
  return ordered[Math.floor(ordered.length / 2)];
}
`, 'utf8');

  fs.writeFileSync(path.join(wtDir, 'test/shift-metrics.test.js'), `import test from 'node:test';
import assert from 'node:assert/strict';
import { sortLatencies, medianLatency } from '../src/shift-metrics.js';

test('sortLatencies and medianLatency sort numerically', () => {
  assert.deepEqual(sortLatencies([120, 25, 8]), [8, 25, 120]);
  assert.equal(medianLatency([120, 25, 8]), 25);
});
`, 'utf8');

  git(wtDir, ['add', 'src/shift-metrics.js', 'test/shift-metrics.test.js']);
  git(wtDir, ['commit', '-m', 'chore(incident): reproduce numeric latency sorting defect']);
  git(wtDir, ['push', '-u', 'origin', baseBranch]);

  // 2. Run LIVE Omega -> Tirion multi-LLM graph on the incident worktree
  const graph = await runNightwatchOmegaGraph({
    shiftId: `live-pr-${tag}`,
    repoDir: wtDir,
    testCmd: `"${process.execPath}" --test test/shift-metrics.test.js`,
    branchName: fixBranch,
    dryRun: false,
    maxRepairTurns: 2
  });

  if (!graph.ok || !graph.state.patch?.ok) {
    throw new Error(`Omega->Tirion live code-fix failed: ${JSON.stringify(graph.trace)}`);
  }

  // 3. Push the verified fix branch & open a real GitHub PR showing the real .js diff
  const actualBranch = graph.state.patch.branchName;
  git(wtDir, ['push', '-u', 'origin', actualBranch]);

  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  let prUrl = null;
  if (token) {
    const res = await fetch('https://api.github.com/repos/K-18/nightwatch-autonomous/pulls', {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'nightwatch-autonomous',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: `fix(tirion): autonomous live-LLM repair of src/shift-metrics.js (${graph.state.diagnosis.provider})`,
        head: actualBranch,
        base: baseBranch,
        body: [
          '## Nightwatch Autonomous — Live Code-Fix PR',
          '',
          `- **Engine:** Future AGI Omega 4-Node Graph (\`${graph.runtime.providerId}\`)`,
          `- **Live LLM Used:** \`${graph.state.diagnosis.usedLiveLLM}\` (\`${graph.state.diagnosis.provider}\` / \`${graph.state.diagnosis.model}\`)`,
          `- **Retrieval Strategy:** \`${graph.state.diagnosis.retrieval?.strategy}\``,
          `- **SHA-256 Receipt:** \`${graph.sha256}\``,
          '',
          'Verified in an isolated `git worktree` with passing `node --test test/shift-metrics.test.js`.'
        ].join('\n')
      })
    });
    if (res.ok) {
      const data = await res.json();
      prUrl = data.html_url;
    }
  }

  console.log(JSON.stringify({
    ok: true,
    usedLiveLLM: graph.state.diagnosis.usedLiveLLM,
    provider: graph.state.diagnosis.provider,
    baseBranch,
    fixBranch: actualBranch,
    prUrl: prUrl || `https://github.com/K-18/nightwatch-autonomous/compare/${baseBranch}...${encodeURIComponent(actualBranch)}?expand=1`,
    sha256: graph.sha256
  }, null, 2));
} finally {
  try {
    git(repoDir, ['worktree', 'remove', '--force', wtDir]);
  } catch {
    fs.rmSync(wtDir, { recursive: true, force: true });
  }
}