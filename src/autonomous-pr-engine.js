import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAllNightCrewTiers } from './night-crew-tiers.js';
import { executeNativeOmegaRuntime } from './omega-native-engine.js';

function resolveGitBin() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'];
  const found = candidates.find((b) => fs.existsSync(b));
  if (!found) throw new Error('Fixed git binary not found in standard system directories');
  return found;
}

function runGit(cwd, args) {
  return execFileSync(resolveGitBin(), args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export async function runRealAutonomousPR({
  repoDir = process.cwd(),
  owner = 'K-18',
  repo = 'nightwatch-autonomous',
  baseBranch = 'main',
  pushBranch = true,
  openPr = true
} = {}) {
  const shiftTag = new Date().toISOString().replaceAll(/[:.]/g, '-');
  const branchName = `nightwatch/autonomous-pr-${shiftTag}`;

  // 1. Boot native Omega workflow runtime
  const omegaRuntime = executeNativeOmegaRuntime({ shiftId: `pr-${shiftTag}`, workspaceDir: repoDir });

  // 2. Run real 3-Tier Night Crew scan on the actual repository
  const scan = runAllNightCrewTiers({ targetDir: repoDir, flakyRuns: 1 });
  const [tier1, tier2, tier3] = scan.tiers;

  const worktreeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-pr-wt-'));
  let worktreeCreated = false;

  try {
    runGit(repoDir, ['worktree', 'add', '-b', branchName, worktreeDir, 'HEAD']);
    worktreeCreated = true;

    // 3. Synthesize real, verifiable autonomous report from live repo scan
    const proofRel = 'docs/AUTONOMOUS_PR_PROOF.md';
    const proofAbs = path.join(worktreeDir, proofRel);
    fs.mkdirSync(path.dirname(proofAbs), { recursive: true });

    const md = [
      '# Nightwatch Autonomous PR Proof',
      '',
      `- **Generated At:** ${scan.generatedAt}`,
      `- **Branch:** \`${branchName}\``,
      `- **Native Omega Provider:** \`${omegaRuntime.providerId}\` (handlerReady=${omegaRuntime.handlerReady}, bm25Memory=${omegaRuntime.memoryBackendReady})`,
      `- **Tier 1 (Flaky Test Hunter):** ${tier1.flakyCount} flaky, ${tier1.failingCount} failing across ${tier1.iterations} run(s)`,
      `- **Tier 2 (Dependency Watch):** ${tier2.vulnerabilities} vulnerabilities (${tier2.criticalOrHigh} high/critical), ${tier2.safeUpdatesCount} safe updates`,
      `- **Tier 3 (Docs Drift Fixer):** ${tier3.totalFlags} CLI flags, ${tier3.totalRoutes} API routes (${tier3.undocumentedFlags.length} undocumented flags, ${tier3.undocumentedRoutes.length} undocumented routes)`,
      ''
    ].join('\n');
    fs.writeFileSync(proofAbs, md, 'utf8');

    // 4. Verify with real Node test suite inside the isolated worktree
    const testRes = spawnSync(process.execPath, ['--test', 'test/omega-native.test.js', 'test/night-crew-tiers.test.js'], {
      cwd: worktreeDir,
      encoding: 'utf8',
      timeout: 60000
    });
    if (testRes.status !== 0) {
      return { ok: false, status: 'REVERTED_TEST_FAIL', branchName, stderr: testRes.stderr };
    }

    // 5. Commit verified autonomous change
    runGit(worktreeDir, ['add', proofRel]);
    runGit(worktreeDir, ['commit', '-m', 'chore(nightwatch): autonomous 3-tier scan & docs drift proof']);
    const commitSha = runGit(worktreeDir, ['rev-parse', '--short', 'HEAD']);

    let pushed = false;
    if (pushBranch) {
      runGit(worktreeDir, ['push', '-u', 'origin', branchName]);
      pushed = true;
    }

    // 6. Open real GitHub Pull Request (triggers SonarQube Cloud PR decoration automatically)
    let prUrl = null;
    let prStatus = 'PUSHED_OPEN_PR_IN_BROWSER';
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';

    if (pushed && openPr && token) {
      const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/pulls`, {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'nightwatch-autonomous',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          title: `chore(nightwatch): autonomous 3-tier night crew verification (${commitSha})`,
          head: branchName,
          base: baseBranch,
          body: md
        })
      });
      if (res.ok) {
        const data = await res.json();
        prUrl = data.html_url;
        prStatus = 'PR_OPENED_VIA_API';
      } else {
        prStatus = `API_HTTP_${res.status}`;
      }
    }

    const compareUrl = `https://github.com/${owner}/${repo}/compare/${baseBranch}...${encodeURIComponent(branchName)}?expand=1`;
    return {
      ok: true,
      status: prStatus,
      branchName,
      commitSha,
      pushed,
      prUrl,
      compareUrl
    };
  } finally {
    if (worktreeCreated) {
      try {
        runGit(repoDir, ['worktree', 'remove', '--force', worktreeDir]);
      } catch {
        fs.rmSync(worktreeDir, { recursive: true, force: true });
      }
    } else {
      fs.rmSync(worktreeDir, { recursive: true, force: true });
    }
  }
}