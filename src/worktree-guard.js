import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const RISKY_SCRIPT_RE = /\b(?:rm\s+-rf\s+\/|Invoke-Expression|iex\b)/i;
function isRiskyScript(value) {
  const text = String(value || '');
  if (RISKY_SCRIPT_RE.test(text)) return true;
  return text.split(/\r?\n/).some((line) => {
    const curlIdx = line.search(/\bcurl\s/i);
    if (curlIdx === -1) return false;
    const pipeIdx = line.indexOf('|', curlIdx);
    return pipeIdx !== -1 && /\|\s*(?:sh|bash)\b/i.test(line.slice(pipeIdx));
  });
}

export function auditRepoTrustBoundaries(repoDir) {
  const findings = [];
  const absRepo = resolve(repoDir);
  const pkgPath = join(absRepo, 'package.json');

  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
      for (const [name, cmd] of Object.entries(scripts)) {
        if (typeof cmd === 'string' && isRiskyScript(cmd)) {
          findings.push(`Risky command pattern in package.json script "${name}"`);
        }
      }
    } catch {
      findings.push('Unable to parse package.json during trust boundary audit');
    }
  }

  return {
    trusted: findings.length === 0,
    findings
  };
}

export function enforceBlastRadiusBudget(
  {
    filesChanged = 0,
    diffLines = 0,
    transitiveDependents = 0
  },
  {
    maxFiles = 5,
    maxDiffLines = 120,
    maxTransitiveDependents = 8
  } = {}
) {
  const violations = [];
  if (Number(filesChanged) > Number(maxFiles)) {
    violations.push(`filesChanged (${filesChanged}) exceeds budget (${maxFiles})`);
  }
  if (Number(diffLines) > Number(maxDiffLines)) {
    violations.push(`diffLines (${diffLines}) exceeds budget (${maxDiffLines})`);
  }
  if (Number(transitiveDependents) > Number(maxTransitiveDependents)) {
    violations.push(
      `transitiveDependents (${transitiveDependents}) exceeds budget (${maxTransitiveDependents})`
    );
  }

  return {
    withinBudget: violations.length === 0,
    violations
  };
}

export function rollbackWorktreeOrBranch({
  repoDir,
  worktreePath = null,
  branchName = null,
  execFn = execFileSync
}) {
  const actions = [];
  if (worktreePath) {
    execFn('git', ['worktree', 'remove', '--force', worktreePath], {
      cwd: repoDir,
      encoding: 'utf8'
    });
    actions.push(`removed worktree ${worktreePath}`);
  }
  if (branchName) {
    execFn('git', ['checkout', '--', '.'], { cwd: repoDir, encoding: 'utf8' });
    execFn('git', ['branch', '-D', branchName], { cwd: repoDir, encoding: 'utf8' });
    actions.push(`deleted branch ${branchName}`);
  }
  return { rolledBack: true, actions };
}
