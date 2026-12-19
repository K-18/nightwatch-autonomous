import fs from 'node:fs';
import path from 'node:path';

const srcDir = path.resolve('src');
const allFiles = fs.readdirSync(srcDir).filter((f) => f.endsWith('.js') || f.endsWith('.mjs')).sort();

function collectReachable(entryFile, visited = new Set()) {
  if (visited.has(entryFile)) return visited;
  const fullPath = path.join(srcDir, entryFile);
  if (!fs.existsSync(fullPath)) return visited;
  visited.add(entryFile);

  const code = fs.readFileSync(fullPath, 'utf8');
  const importRegex = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g;
  for (const match of code.matchAll(importRegex)) {
    const raw = match[1] || match[2];
    if (!raw) continue;
    const resolved = path.basename(raw.endsWith('.js') || raw.endsWith('.mjs') ? raw : `${raw}.js`);
    if (allFiles.includes(resolved)) collectReachable(resolved, visited);
  }
  return visited;
}

const cliReachable = collectReachable('nightshift-cli.js');
const dashReachable = collectReachable('dashboard.js');

console.log('=== NIGHTWATCH SPINE AUDIT (src/) ===');
const summary = { CORE_SPINE: [], DASHBOARD_ISLAND: [], ORPHAN: [] };

for (const file of allFiles) {
  let bucket = 'ORPHAN';
  if (cliReachable.has(file)) bucket = 'CORE_SPINE';
  else if (dashReachable.has(file)) bucket = 'DASHBOARD_ISLAND';
  summary[bucket].push(file);
  console.log(`${bucket.padEnd(17)} | src/${file}`);
}

console.log(`\nTotals: CORE_SPINE=${summary.CORE_SPINE.length} | DASHBOARD_ISLAND=${summary.DASHBOARD_ISLAND.length} | ORPHAN=${summary.ORPHAN.length}`);