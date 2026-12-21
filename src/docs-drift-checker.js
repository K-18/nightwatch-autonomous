import fs from 'node:fs';
import path from 'node:path';

function readPackageScripts(repoRoot) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    return new Set(Object.keys(pkg.scripts || {}));
  } catch {
    return new Set();
  }
}

function collectMarkdownFiles(repoRoot) {
  const files = [];
  const rootReadme = path.join(repoRoot, 'README.md');
  if (fs.existsSync(rootReadme)) files.push(rootReadme);
  const docsDir = path.join(repoRoot, 'docs');
  if (fs.existsSync(docsDir)) {
    for (const entry of fs.readdirSync(docsDir)) {
      if (entry.endsWith('.md')) files.push(path.join(docsDir, entry));
    }
  }
  return files;
}

function checkRelativeLinks(repoRoot, filePath, text, findings) {
  const relFile = path.relative(repoRoot, filePath).replaceAll('\\', '/');
  let pos = text.indexOf('](./');
  while (pos !== -1) {
    const start = pos + 2;
    let end = start;
    while (end < text.length && text[end] !== ')' && text[end] !== '#' && text[end] > ' ') {
      end += 1;
    }
    const relTarget = text.slice(start, end);
    if (relTarget.length > 2) {
      const target = path.resolve(path.dirname(filePath), relTarget);
      if (!fs.existsSync(target)) {
        findings.push({ kind: 'BROKEN_LINK', file: relFile, target: relTarget });
      }
    }
    pos = text.indexOf('](./', end);
  }
}

function checkNpmScripts(repoRoot, filePath, text, scripts, findings) {
  if (scripts.size === 0) return;
  const relFile = path.relative(repoRoot, filePath).replaceAll('\\', '/');
  const scriptRe = /npm run ([a-zA-Z0-9:_-]+)/g;
  let match = scriptRe.exec(text);
  while (match !== null) {
    const name = match[1];
    if (!scripts.has(name)) {
      findings.push({ kind: 'MISSING_SCRIPT', file: relFile, script: name });
    }
    match = scriptRe.exec(text);
  }
}

export function scanDocsDrift(repoRoot) {
  const scripts = readPackageScripts(repoRoot);
  const mdFiles = collectMarkdownFiles(repoRoot);
  const findings = [];

  for (const fp of mdFiles) {
    const text = fs.readFileSync(fp, 'utf8');
    checkRelativeLinks(repoRoot, fp, text, findings);
    checkNpmScripts(repoRoot, fp, text, scripts, findings);
  }

  return {
    ok: findings.length === 0,
    filesScanned: mdFiles.length,
    driftCount: findings.length,
    findings: findings.slice(0, 25),
    tirionBrief: findings.length === 0
      ? 'No docs drift detected; README and docs/ match repository state.'
      : `Fix ${findings.length} docs drift finding(s) in isolated worktree.`
  };
}