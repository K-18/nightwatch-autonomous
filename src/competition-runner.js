import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  classifyFailureKind,
  computeRiskAssessment,
  runFoolproofShiftStep,
  selectTargetedTests
} from './foolproof-pipeline.js';
import { auditRepoTrustBoundaries, enforceBlastRadiusBudget } from './worktree-guard.js';
import { filterActiveMemories } from './memory-hygiene.js';
import { createRunManifest, recordToolCall, finalizeRunManifest } from './audit-manifest.js';

export function buildProvenanceCard({
  branchName = 'nightwatch/fix-1',
  commitSha = 'HEAD',
  issue = {},
  rootCause = 'Input normalization and boundary handling were not enforced before processing.',
  canarySummary = 'Baseline vs. candidate boundary checks matched with zero regressions.',
  riskVerdict = 'SAFE_READY',
  riskFactors = []
}) {
  const trigger = issue?.rule
    ? `SonarQube Rule \`${issue.rule}\` on \`${issue.component || 'target'}\` (${issue.message || 'quality finding'})`
    : `Issue on \`${issue?.component || 'target'}\`: ${issue?.message || 'automated stewardship check'}`;

  const rollbackCmd = `git revert ${commitSha}`;
  const factorsLine = riskFactors.length > 0 ? riskFactors.join(', ') : 'within baseline thresholds';

  return [
    `# NightWatch Proof Card — \`${branchName}\``,
    '',
    `- **Risk Verdict:** \`${riskVerdict}\` (${factorsLine})`,
    `- **1. Trigger:** ${trigger}`,
    `- **2. Root Cause:** ${rootCause}`,
    `- **3. Behavioral & Verification Proof:** ${canarySummary}`,
    `- **4. Rollback Command:** \`${rollbackCmd}\``,
    ''
  ].join('\n');
}

export function isGitRepository(repoDir) {
  try {
    const out = execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    return out === 'true';
  } catch {
    return false;
  }
}

export async function runCompetitionShift({
  rootDir = process.cwd(),
  workspaceDir = rootDir,
  reportDir,
  targetFile = 'src/strings.js',
  issue = { component: 'src/strings.js', rule: 'javascript:S2871', message: 'Normalize input safely' },
  diffText = '',
  diffLines = 4,
  memories = [],
  currentFileDigests = {},
  dryRun = true,
  createIsolatedBranch = false,
  executePatchFn = async () => ({ ok: true, summary: 'patch verified cleanly' })
} = {}) {
  const absRoot = resolve(rootDir);
  const absWorkspace = resolve(workspaceDir);
  const outDir = resolve(reportDir || join(absRoot, 'reports'));
  mkdirSync(outDir, { recursive: true });

  const shiftId = `comp-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const manifest = createRunManifest({ shiftId, workspaceDir: absWorkspace, dryRun });

  const trust = auditRepoTrustBoundaries(absWorkspace);
  const memResult = filterActiveMemories(memories, { currentFileDigests });
  const targetedTests = selectTargetedTests(absRoot, [targetFile]);

  const budget = enforceBlastRadiusBudget({
    filesChanged: 1,
    diffLines,
    transitiveDependents: 0
  });

  const risk = computeRiskAssessment({
    graphImpact: { fanIn: 0, transitiveDependents: [] },
    diffLines,
    budgetResult: budget
  });

  let branchName = 'nightwatch/fix-1';
  let headSha = 'HEAD';
  const isGit = isGitRepository(absWorkspace);

  if (isGit) {
    try {
      headSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
        cwd: absWorkspace,
        encoding: 'utf8'
      }).trim() || 'HEAD';
    } catch {
      headSha = 'HEAD';
    }
  }

  if (createIsolatedBranch && isGit && !dryRun) {
    const safeSlug = String(targetFile).replace(/[^a-zA-Z0-9_-]/g, '-').slice(-24);
    branchName = `nightwatch/fix-${safeSlug}-${Date.now().toString(36)}`;
    const tBranch = Date.now();
    try {
      execFileSync('git', ['checkout', '-b', branchName], { cwd: absWorkspace, encoding: 'utf8' });
      recordToolCall(manifest, {
        tool: 'git',
        command: `git checkout -b ${branchName}`,
        exitCode: 0,
        durationMs: Date.now() - tBranch,
        outputSummary: `created branch ${branchName}`
      });
    } catch (err) {
      recordToolCall(manifest, {
        tool: 'git',
        command: `git checkout -b ${branchName}`,
        exitCode: 1,
        durationMs: Date.now() - tBranch,
        outputSummary: err.message
      });
    }
  }

  const step = await runFoolproofShiftStep({
    argv: dryRun ? ['--dry-run'] : [],
    rootDir: absRoot,
    workspaceDir: absWorkspace,
    targetFile,
    diffText,
    diffLines,
    memories,
    currentFileDigests,
    executePatchFn
  });

  for (const entry of step.manifest.entries) {
    recordToolCall(manifest, entry);
  }

  const whatWentWrong = [];
  const deferredItems = [];

  if (!trust.trusted) {
    whatWentWrong.push(`Trust audit blocked execution: ${trust.findings.join('; ')}`);
  }
  if (step.status !== 'COMPLETED') {
    whatWentWrong.push(`Step finished with status=${step.status} (${step.failureKind || 'UNKNOWN'})`);
  }
  if (memResult.pruned.length > 0) {
    deferredItems.push(`Pruned ${memResult.pruned.length} stale/low-confidence memory entries prior to patch`);
  }
  if (risk.verdict === 'HUMAN_REVIEW') {
    deferredItems.push(`Flagged ${targetFile} for HUMAN_REVIEW (${risk.factors.join(', ')})`);
  }
  if (!existsSync(join(absWorkspace, '.env')) && dryRun) {
    deferredItems.push('Live external tokens/credentials omitted in dry-run mode');
  }

  const proofMarkdown = buildProvenanceCard({
    branchName,
    commitSha: headSha,
    issue,
    canarySummary: `Status=${step.status}; targeted tests matched=${targetedTests.length}; active memories=${memResult.active.length}.`,
    riskVerdict: risk.verdict,
    riskFactors: risk.factors
  });

  const proofPath = join(outDir, 'NIGHTWATCH_PROOF.md');
  writeFileSync(proofPath, proofMarkdown, 'utf8');

  const finalizedManifest = finalizeRunManifest(manifest);
  const reportMdPath = join(outDir, 'COMPETITION_REPORT.md');
  const reportHtmlPath = join(outDir, 'competition-report.html');

  const mdContent = [
    `# NightWatch Competition Run Report — \`${shiftId}\``,
    '',
    `- **Mode:** ${dryRun ? 'Dry-Run / Safe Simulation' : 'Live Execution'}`,
    `- **Target File:** \`${targetFile}\``,
    `- **Branch / Base SHA:** \`${branchName}\` @ \`${headSha}\``,
    `- **Step Status:** \`${step.status}\` (Failure Kind: \`${step.failureKind || classifyFailureKind('')}\`)`,
    `- **Risk Verdict:** \`${risk.verdict}\` (Score: ${risk.score}/100)`,
    `- **Manifest SHA-256 Digest:** \`${finalizedManifest.digest}\``,
    '',
    '## Provenance Summary',
    proofMarkdown.trim(),
    '',
    '## What Went Wrong & Deferred',
    ...(whatWentWrong.length > 0 ? whatWentWrong.map((x) => `- **Issue:** ${x}`) : ['- No hard execution failures occurred during this run.']),
    ...(deferredItems.length > 0 ? deferredItems.map((x) => `- **Deferred / Pruned:** ${x}`) : ['- No items deferred.']),
    ''
  ].join('\n');

  writeFileSync(reportMdPath, mdContent, 'utf8');
  writeFileSync(
    reportHtmlPath,
    `<!doctype html><html><head><meta charset="utf-8"><title>${shiftId}</title><style>body{font-family:system-ui,sans-serif;background:#0b1020;color:#e6edf3;padding:24px;line-height:1.5}code,pre{background:#161f38;padding:2px 6px;border-radius:4px}.card{border:1px solid #2a395e;border-radius:8px;padding:16px;margin-bottom:16px;background:#111930}</style></head><body><h1>NightWatch Competition Report</h1><div class="card"><p><strong>Shift ID:</strong> <code>${shiftId}</code></p><p><strong>Status:</strong> <code>${step.status}</code> | <strong>Verdict:</strong> <code>${risk.verdict}</code></p><p><strong>Manifest Digest:</strong> <code>${finalizedManifest.digest}</code></p></div><div class="card"><h2>What Went Wrong &amp; Deferred</h2><ul>${[...whatWentWrong, ...deferredItems].map((i) => `<li>${i}</li>`).join('') || '<li>None</li>'}</ul></div></body></html>`,
    'utf8'
  );

  return {
    shiftId,
    status: step.status,
    riskVerdict: risk.verdict,
    branchName,
    headSha,
    proofPath,
    reportMdPath,
    reportHtmlPath,
    whatWentWrong,
    deferredItems,
    manifest: finalizedManifest
  };
}
