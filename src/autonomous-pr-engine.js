import { loadLocalEnv } from './env-loader.js';
loadLocalEnv();
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAllNightCrewTiers } from './night-crew-tiers.js';
import { executeNativeOmegaRuntime } from './omega-native-engine.js';
import { diagnoseAndSynthesizeEdits } from './autonomous-diagnoser.js';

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

function applySynthesizedEdits(worktreeDir, edits) {
  const touched = [];
  for (const edit of edits) {
    if (!edit?.file || typeof edit.find !== 'string' || typeof edit.replace !== 'string') continue;
    if (edit.file.startsWith('test/')) continue; // Never mutate test assertions
    const abs = path.resolve(worktreeDir, edit.file);
    if (!abs.startsWith(path.resolve(worktreeDir)) || !fs.existsSync(abs)) continue;
    const before = fs.readFileSync(abs, 'utf8');
    if (!before.includes(edit.find)) continue;
    fs.writeFileSync(abs, before.replace(edit.find, edit.replace), 'utf8');
    touched.push(edit.file);
  }
  return [...new Set(touched)].sort((a, b) => a.localeCompare(b));
}

export async function runRealAutonomousPR({
  repoDir = process.cwd(),
  owner = 'K-18',
  repo = 'nightwatch-autonomous',
  baseBranch = 'main',
  testArgs = ['--test', 'test/omega-native.test.js', 'test/night-crew-tiers.test.js'],
  pushBranch = true,
  openPr = true
} = {}) {
  const shiftTag = new Date().toISOString().replaceAll(/[:.]/g, '-');
  const branchName = `nightwatch/autonomous-pr-${shiftTag}`;

  // 1. Boot native Omega workflow runtime
  const omegaRuntime = executeNativeOmegaRuntime({ shiftId: `pr-${shiftTag}`, workspaceDir: repoDir });

  // 2. Run real 3-Tier Night Crew scan
  const scan = runAllNightCrewTiers({ targetDir: repoDir, flakyRuns: 1 });
  const [tier1, tier2, tier3] = scan.tiers;

  const worktreeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-pr-wt-'));
  let worktreeCreated = false;

  try {
    runGit(repoDir, ['worktree', 'add', '-b', branchName, worktreeDir, 'HEAD']);
    worktreeCreated = true;

    // 3. Run real test suite; if failing, dispatch live multi-LLM Tirion to fix real .js code
    let testRes = spawnSync(process.execPath, testArgs, { cwd: worktreeDir, encoding: 'utf8', timeout: 60000 });
    let codeFilesPatched = [];
    let diagnosisMeta = { mode: 'repo-already-green', usedLiveLLM: false, provider: 'none' };

    if (testRes.status !== 0) {
      const diagnosis = await diagnoseAndSynthesizeEdits({
        repoDir: worktreeDir,
        testOutput: `${testRes.stdout || ''}\n${testRes.stderr || ''}`
      });
      diagnosisMeta = {
        mode: diagnosis.mode,
        usedLiveLLM: diagnosis.usedLiveLLM,
        provider: diagnosis.provider,
        model: diagnosis.model
      };
      codeFilesPatched = applySynthesizedEdits(worktreeDir, diagnosis.edits || []);
      // Re-run tests after live code patch
      testRes = spawnSync(process.execPath, testArgs, { cwd: worktreeDir, encoding: 'utf8', timeout: 60000 });
      if (testRes.status !== 0) {
        return {
          ok: false,
          status: 'REVERTED_CODE_PATCH_TEST_FAIL',
          branchName,
          codeFilesPatched,
          diagnosis: diagnosisMeta,
          stderr: testRes.stderr
        };
      }
    }

    // 4. Write verifiable proof receipt alongside any patched code files
    const proofRel = 'docs/AUTONOMOUS_PR_PROOF.md';
    const proofAbs = path.join(worktreeDir, proofRel);
    fs.mkdirSync(path.dirname(proofAbs), { recursive: true });

    const md = [
      '# Nightwatch Autonomous PR Proof',
      '',
      `- **Generated At:** ${scan.generatedAt}`,
      `- **Branch:** \`${branchName}\``,
      `- **Native Omega Provider:** \`${omegaRuntime.providerId}\` (handlerReady=${omegaRuntime.handlerReady}, bm25Memory=${omegaRuntime.memoryBackendReady})`,
      `- **Tirion Repair Engine:** mode=\`${diagnosisMeta.mode}\`, usedLiveLLM=\`${diagnosisMeta.usedLiveLLM}\`, provider=\`${diagnosisMeta.provider}\``,
      `- **Code Files Patched:** ${codeFilesPatched.length > 0 ? codeFilesPatched.map((f) => `\`${f}\``).join(', ') : 'None (repository tests already passing)'}`,
      `- **Tier 1 (Flaky Test Hunter):** ${tier1.flakyCount} flaky, ${tier1.failingCount} failing across ${tier1.iterations} run(s)`,
      `- **Tier 2 (Dependency Watch):** ${tier2.vulnerabilities} vulnerabilities (${tier2.criticalOrHigh} high/critical), ${tier2.safeUpdatesCount} safe updates`,
      `- **Tier 3 (Docs Drift Fixer):** ${tier3.totalFlags} CLI flags, ${tier3.totalRoutes} API routes`,
      ''
    ].join('\n');
    fs.writeFileSync(proofAbs, md, 'utf8');

    // 5. Commit verified changes (real code fixes + proof)
    runGit(worktreeDir, ['add', proofRel, ...codeFilesPatched]);
    const commitMsg = codeFilesPatched.length > 0
      ? `fix(nightwatch): autonomous live-LLM repair (${codeFilesPatched.length} code file(s))`
      : 'chore(nightwatch): autonomous 3-tier scan & verification proof';
    runGit(worktreeDir, ['commit', '-m', commitMsg]);
    const commitSha = runGit(worktreeDir, ['rev-parse', '--short', 'HEAD']);

    let pushed = false;
    if (pushBranch) {
      runGit(worktreeDir, ['push', '-u', 'origin', branchName]);
      pushed = true;
    }

    // 6. Open real GitHub Pull Request (triggers SonarQube Cloud PR decoration)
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
          title: `${commitMsg} (${commitSha})`,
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
      codeFilesPatched,
      diagnosis: diagnosisMeta,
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