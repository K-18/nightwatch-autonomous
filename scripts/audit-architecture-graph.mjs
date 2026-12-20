import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function walkJs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (['node_modules', '.git', 'runs', '.nightwatch'].includes(ent.name)) continue;
      walkJs(full, out);
    } else if (/\.(m?js)$/.test(ent.name)) {
      out.push(path.relative(root, full).replaceAll('\\', '/'));
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function parseLocalImports(fileRel, validSet) {
  const txt = fs.readFileSync(path.join(root, fileRel), 'utf8');
  const deps = new Set();
  const re = /\b(?:import|export)\b[^'"\n]{1,120}\bfrom\s+['"](\.[^'"\n]+)['"]|import\(\s*['"](\.[^'"\n]+)['"]\s*\)/g;
  for (const m of txt.matchAll(re)) {
    const spec = m[1] || m[2];
    if (!spec) continue;
    const resolved = path.relative(root, path.resolve(root, path.dirname(fileRel), spec)).replaceAll('\\', '/');
    if (validSet.has(resolved)) deps.add(resolved);
  }
  return [...deps];
}

function reachable(seeds, importsOf) {
  const seen = new Set();
  const stack = [...seeds].filter((s) => importsOf.has(s));
  while (stack.length > 0) {
    const cur = stack.pop();
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const dep of importsOf.get(cur) || []) {
      if (!seen.has(dep)) stack.push(dep);
    }
  }
  return seen;
}

const srcFiles = walkJs(path.join(root, 'src'));
const scriptFiles = walkJs(path.join(root, 'scripts'));
const testFiles = walkJs(path.join(root, 'test'));
const allFiles = [...srcFiles, ...scriptFiles, ...testFiles];
const validSet = new Set(allFiles);
const importsOf = new Map();
const importedBy = new Map(allFiles.map((f) => [f, []]));

for (const f of allFiles) {
  const deps = parseLocalImports(f, validSet);
  importsOf.set(f, deps);
  for (const d of deps) importedBy.get(d).push(f);
}

const omegaLive = reachable(['scripts/run-6h-shift.mjs', 'scripts/generate-morning-handover.mjs', 'src/dashboard.js'], importsOf);
const legacyLive = reachable(['src/nightshift-cli.js', 'src/supervisor.js', 'src/worker.js', 'src/run-nightwatch.js'], importsOf);

const orphans = srcFiles.filter((f) => !omegaLive.has(f) && !legacyLive.has(f) && (importedBy.get(f) || []).length === 0);
const omegaCount = srcFiles.filter((f) => omegaLive.has(f)).length;
const summary = { totalSrc: srcFiles.length, omegaLive: omegaCount, legacyCli: srcFiles.length - omegaCount - orphans.length, orphans };

console.log('ARCH_AUDIT:', JSON.stringify(summary));
if (orphans.length > 0) {
  throw new Error('Orphan src modules detected: ' + orphans.join(', '));
}
