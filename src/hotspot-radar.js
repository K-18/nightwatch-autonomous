import { existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildImportDependencyGraph } from './dep-graph.js';

function listSourceFiles(rootDir, acc = []) {
  if (!rootDir || !existsSync(rootDir)) return acc;
  for (const entry of readdirSync(rootDir)) {
    if (entry === 'node_modules' || entry === '.git' || entry === 'reports' || entry === 'state') {
      continue;
    }
    const full = join(rootDir, entry);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      listSourceFiles(full, acc);
    } else if (['.js', '.mjs', '.cjs'].includes(extname(entry))) {
      acc.push(full);
    }
  }
  return acc;
}

export function collectRecentGitChurn(repoDir, { maxCommits = 50, execFn = execFileSync } = {}) {
  const churn = new Map();
  if (!repoDir || !existsSync(repoDir)) return churn;
  try {
    const raw = execFn('git', ['log', `-n${Math.max(1, Number(maxCommits) || 50)}`, '--name-only', '--pretty=format:'], {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    for (const line of String(raw || '').split(/\r?\n/)) {
      const clean = line.trim().replace(/\\/g, '/');
      if (!clean) continue;
      churn.set(clean, (churn.get(clean) || 0) + 1);
    }
  } catch {
    // Non-git workspace or git unavailable; return empty churn map safely
  }
  return churn;
}

export function computeHotspotRadar(
  rootDir,
  {
    churnByFile = {},
    failuresByFile = {},
    includeGitChurn = false,
    limit = 10,
    execFn = execFileSync
  } = {}
) {
  const files = listSourceFiles(rootDir);
  const { fanInMap, fanOutMap } = buildImportDependencyGraph(rootDir);
  const gitChurn = includeGitChurn ? collectRecentGitChurn(rootDir, { execFn }) : new Map();

  const scored = [];
  for (const absFile of files) {
    const rel = relative(rootDir, absFile).replace(/\\/g, '/');
    const fanIn = (fanInMap.get(rel) || new Set()).size;
    const fanOut = (fanOutMap.get(rel) || new Set()).size;

    const visited = new Set([...(fanInMap.get(rel) || [])]);
    const queue = [...visited];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const dep of fanInMap.get(cur) || []) {
        if (!visited.has(dep) && dep !== rel) {
          visited.add(dep);
          queue.push(dep);
        }
      }
    }

    const transitiveDependents = visited.size;
    const rawChurn = Number(churnByFile[rel] ?? gitChurn.get(rel) ?? 0);
    const churn = Number.isFinite(rawChurn) && rawChurn > 0 ? rawChurn : 0;

    const rawFailures = Number(failuresByFile[rel] ?? 0);
    const failures = Number.isFinite(rawFailures) && rawFailures > 0 ? rawFailures : 0;

    const reasons = [];
    let score = 0;

    const fanInPts = Math.min(35, fanIn * 10);
    if (fanInPts > 0) {
      score += fanInPts;
      reasons.push(`fanIn=${fanIn} (+${fanInPts})`);
    }

    const transPts = Math.min(20, transitiveDependents * 5);
    if (transPts > 0) {
      score += transPts;
      reasons.push(`transitive=${transitiveDependents} (+${transPts})`);
    }

    const churnPts = Math.min(25, churn * 5);
    if (churnPts > 0) {
      score += churnPts;
      reasons.push(`churn=${churn} (+${churnPts})`);
    }

    const failPts = Math.min(20, failures * 10);
    if (failPts > 0) {
      score += failPts;
      reasons.push(`pastFailures=${failures} (+${failPts})`);
    }

    const fragilityScore = Math.max(0, Math.min(100, Math.round(score)));
    scored.push({
      file: rel,
      fragilityScore,
      fanIn,
      fanOut,
      transitiveDependents,
      churn,
      failures,
      reasons
    });
  }

  scored.sort((a, b) => b.fragilityScore - a.fragilityScore || b.fanIn - a.fanIn || a.file.localeCompare(b.file));
  const safeLimit = Math.max(1, Number(limit) || 10);
  return scored.slice(0, safeLimit);
}
