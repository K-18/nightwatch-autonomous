import fs from 'node:fs';
import path from 'node:path';

const IGNORED_DIRS = new Set(['node_modules', '.git', 'runs', 'coverage', 'dist', 'build', '.nightwatch']);
const BRANCH_TOKENS = ['if (', 'else if', 'for (', 'while (', 'switch (', 'catch (', ' && ', ' || ', ' ? '];

function listJsFiles(rootDir, subDir) {
  const start = path.join(rootDir, subDir);
  if (!fs.existsSync(start)) return [];
  const results = [];
  const stack = [start];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (IGNORED_DIRS.has(ent.name)) continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (ent.isFile() && (ent.name.endsWith('.js') || ent.name.endsWith('.mjs'))) {
        results.push(full);
      }
    }
  }
  return results.sort((a, b) => a.localeCompare(b));
}

function extractExportedSymbols(content) {
  const symbols = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    const fnMatch = /^export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(line);
    if (fnMatch) {
      symbols.push({ name: fnMatch[1], kind: 'function', line: i + 1 });
      continue;
    }
    const clsMatch = /^export\s+class\s+([A-Za-z_$][A-Za-z0-9_$]*)/.exec(line);
    if (clsMatch) {
      symbols.push({ name: clsMatch[1], kind: 'class', line: i + 1 });
    }
  }
  return symbols;
}

function scoreFunctionBlock(lines, startIdx) {
  let depth = 0;
  let seenOpen = false;
  let complexity = 1;
  const maxLines = Math.min(lines.length, startIdx + 120);
  for (let i = startIdx; i < maxLines; i += 1) {
    const line = lines[i];
    for (const tok of BRANCH_TOKENS) {
      if (line.includes(tok)) {
        complexity += 1 + Math.max(0, depth - 1);
      }
    }
    for (const ch of line) {
      if (ch === '{') {
        depth += 1;
        seenOpen = true;
      } else if (ch === '}') {
        depth = Math.max(0, depth - 1);
      }
    }
    if (seenOpen && depth === 0) break;
  }
  return complexity;
}

function buildTestScaffold(relFile, symbolName) {
  const importPath = '../' + relFile.replaceAll('\\', '/');
  return [
    "import test from 'node:test';",
    "import assert from 'node:assert/strict';",
    `import { ${symbolName} } from '${importPath}';`,
    '',
    `test('${symbolName} handles valid and edge inputs deterministically', () => {`,
    `  assert.equal(typeof ${symbolName}, 'function');`,
    '});'
  ].join('\n');
}

function auditSupplyChain(targetRepo) {
  const pkgPath = path.join(targetRepo, 'package.json');
  const findings = [];
  if (!fs.existsSync(pkgPath)) {
    return { ok: true, findings: [], dependencyCount: 0, hasEnginesConstraint: false };
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const hasEngines = Boolean(pkg.engines?.node);
    if (!hasEngines) {
      findings.push({ severity: 'LOW', code: 'MISSING_NODE_ENGINES', detail: 'package.json lacks engines.node runtime pin' });
    }
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    for (const [name, ver] of Object.entries(deps)) {
      const v = String(ver || '').trim();
      if (v === '*' || v === 'latest' || v.startsWith('http://')) {
        findings.push({ severity: 'HIGH', code: 'UNPINNED_DEPENDENCY', detail: `${name}@${v} is unpinned or insecure` });
      }
    }
    const scripts = pkg.scripts || {};
    for (const hook of ['preinstall', 'install', 'postinstall']) {
      if (scripts[hook]) {
        findings.push({ severity: 'MEDIUM', code: 'LIFECYCLE_HOOK', detail: `package.json defines ${hook} script` });
      }
    }
    return {
      ok: !findings.some((f) => f.severity === 'HIGH'),
      findings,
      dependencyCount: Object.keys(deps).length,
      hasEnginesConstraint: hasEngines
    };
  } catch {
    return { ok: false, findings: [{ severity: 'HIGH', code: 'INVALID_PACKAGE_JSON', detail: 'Could not parse package.json' }], dependencyCount: 0, hasEnginesConstraint: false };
  }
}

function countDebtMarkers(content) {
  let count = 0;
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    if (/\b(TODO|FIXME|HACK)\b/.test(line)) count += 1;
  }
  return count;
}

export function runPracticalSreBacklog(targetRepo = process.cwd()) {
  const started = Date.now();
  const srcFiles = listJsFiles(targetRepo, 'src');
  const testFiles = listJsFiles(targetRepo, 'test');
  const testCorpus = testFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

  const untestedExports = [];
  const complexityWarnings = [];
  let totalExports = 0;
  let todoDebtCount = 0;

  for (const fullPath of srcFiles) {
    const rel = path.relative(targetRepo, fullPath).replaceAll('\\', '/');
    const content = fs.readFileSync(fullPath, 'utf8');
    const lines = content.split(/\r?\n/);
    todoDebtCount += countDebtMarkers(content);

    const exportsFound = extractExportedSymbols(content);
    totalExports += exportsFound.length;

    for (const sym of exportsFound) {
      if (!testCorpus.includes(sym.name)) {
        untestedExports.push({
          file: rel,
          symbol: sym.name,
          kind: sym.kind,
          line: sym.line,
          scaffold: sym.kind === 'function' ? buildTestScaffold(rel, sym.name) : null
        });
      }
      if (sym.kind === 'function') {
        const score = scoreFunctionBlock(lines, sym.line - 1);
        if (score >= 12) {
          complexityWarnings.push({
            file: rel,
            symbol: sym.name,
            line: sym.line,
            estimatedComplexity: score,
            threshold: 15,
            status: score >= 15 ? 'EXCEEDS_SONAR_S3776' : 'APPROACHING_S3776'
          });
        }
      }
    }
  }

  complexityWarnings.sort((a, b) => b.estimatedComplexity - a.estimatedComplexity);
  const supplyChain = auditSupplyChain(targetRepo);
  const testedCount = Math.max(0, totalExports - untestedExports.length);
  const exportCoveragePct = totalExports > 0 ? Math.round((testedCount / totalExports) * 100) : 100;

  return {
    schemaVersion: 'nightwatch-sre-backlog-v1',
    scannedAt: new Date().toISOString(),
    targetRepo,
    durationMs: Date.now() - started,
    filesScanned: srcFiles.length,
    testFilesScanned: testFiles.length,
    totalExports,
    exportCoveragePct,
    todoDebtCount,
    untestedExportsCount: untestedExports.length,
    topUntestedExports: untestedExports.slice(0, 6),
    complexityWarningsCount: complexityWarnings.length,
    topComplexityWarnings: complexityWarnings.slice(0, 6),
    supplyChain
  };
}
