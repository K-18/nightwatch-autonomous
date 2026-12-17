import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';

const IMPORT_RE = /(?:import\s+(?:[^'"]+\s+from\s+)?|require\()\s*['"]([^'"]+)['"]/g;

function collectJsFiles(rootDir, acc = []) {
  for (const entry of readdirSync(rootDir)) {
    if (entry === 'node_modules' || entry === '.git') continue;
    const full = join(rootDir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectJsFiles(full, acc);
    } else if (['.js', '.mjs', '.cjs'].includes(extname(entry))) {
      acc.push(full);
    }
  }
  return acc;
}

export function buildImportDependencyGraph(rootDir) {
  const files = collectJsFiles(rootDir);
  const fanOutMap = new Map();
  const fanInMap = new Map();

  for (const f of files) {
    const rel = relative(rootDir, f).replace(/\\/g, '/');
    fanOutMap.set(rel, new Set());
    if (!fanInMap.has(rel)) fanInMap.set(rel, new Set());
  }

  for (const f of files) {
    const rel = relative(rootDir, f).replace(/\\/g, '/');
    const content = readFileSync(f, 'utf8');
    IMPORT_RE.lastIndex = 0;
    let match;
    while ((match = IMPORT_RE.exec(content)) !== null) {
      const spec = match[1];
      if (!spec.startsWith('.')) continue;
      const baseResolved = resolve(dirname(f), spec);
      const candidates = [
        baseResolved,
        `${baseResolved}.js`,
        `${baseResolved}.mjs`,
        join(baseResolved, 'index.js')
      ];
      const targetAbs = candidates.find((c) => files.includes(c));
      if (targetAbs) {
        const targetRel = relative(rootDir, targetAbs).replace(/\\/g, '/');
        fanOutMap.get(rel).add(targetRel);
        if (!fanInMap.has(targetRel)) fanInMap.set(targetRel, new Set());
        fanInMap.get(targetRel).add(rel);
      }
    }
  }

  return { fanInMap, fanOutMap };
}

export function analyzeBlastRadiusFromGraph(rootDir, targetRelPath, { maxFanIn = 3 } = {}) {
  const normTarget = String(targetRelPath || '').replace(/\\/g, '/').replace(/^\.\//, '');
  const { fanInMap, fanOutMap } = buildImportDependencyGraph(rootDir);

  const directDependents = [...(fanInMap.get(normTarget) || [])];
  const directDependencies = [...(fanOutMap.get(normTarget) || [])];

  const visited = new Set(directDependents);
  const queue = [...directDependents];
  while (queue.length > 0) {
    const current = queue.shift();
    for (const next of fanInMap.get(current) || []) {
      if (!visited.has(next) && next !== normTarget) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  const fanIn = directDependents.length;
  const fanOut = directDependencies.length;
  const transitiveDependents = [...visited];
  const requiresHumanReview = fanIn >= maxFanIn || transitiveDependents.length > maxFanIn;

  return {
    file: normTarget,
    fanIn,
    fanOut,
    directDependents,
    directDependencies,
    transitiveDependents,
    requiresHumanReview
  };
}
