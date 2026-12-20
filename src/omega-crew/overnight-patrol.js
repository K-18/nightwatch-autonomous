import fs from 'node:fs';
import path from 'node:path';

export const PATROL_SCHEMA_VERSION = 'nightwatch-patrol-v1';

function extractNpmRunCommands(markdown) {
  const found = new Set();
  const lines = String(markdown || '').split('\n');
  for (const line of lines) {
    let idx = line.indexOf('npm run ');
    while (idx !== -1) {
      const rest = line.slice(idx + 8);
      const token = rest.split(/[\s`'",;)]/)[0] || '';
      if (token && /^[a-zA-Z0-9:_-]+$/.test(token)) {
        found.add(token);
      }
      idx = line.indexOf('npm run ', idx + 8);
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

export function runDocsDriftPatrol(repoRoot = process.cwd()) {
  const root = path.resolve(repoRoot);
  const pkgPath = path.join(root, 'package.json');
  const readmePath = path.join(root, 'README.md');

  if (!fs.existsSync(pkgPath) || !fs.existsSync(readmePath)) {
    return {
      schemaVersion: PATROL_SCHEMA_VERSION,
      ok: false,
      checkedCommands: 0,
      missingScripts: [],
      driftCount: 1,
      summary: 'MISSING_PACKAGE_OR_README'
    };
  }

  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch {
    return {
      schemaVersion: PATROL_SCHEMA_VERSION,
      ok: false,
      checkedCommands: 0,
      missingScripts: [],
      driftCount: 1,
      summary: 'INVALID_PACKAGE_JSON'
    };
  }

  const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const readme = fs.readFileSync(readmePath, 'utf8');
  const referenced = extractNpmRunCommands(readme);
  const missingScripts = referenced.filter((cmd) => !Object.hasOwn(scripts, cmd));
  const nodeEngine = String(pkg.engines?.node || 'unspecified');

  return {
    schemaVersion: PATROL_SCHEMA_VERSION,
    ok: missingScripts.length === 0,
    nodeEngine,
    checkedCommands: referenced.length,
    missingScripts,
    driftCount: missingScripts.length,
    summary: missingScripts.length === 0
      ? `ZERO_DRIFT (${referenced.length} README commands verified against package.json)`
      : `DRIFT_DETECTED (${missingScripts.length} missing script(s): ${missingScripts.join(', ')})`
  };
}
