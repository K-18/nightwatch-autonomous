import fs from 'node:fs';
import { join } from 'node:path';

export function scanWorkspaceIssues(targetDir) {
  const srcDir = join(targetDir, 'src');
  const issues = [];
  if (!fs.existsSync(srcDir)) return issues;

  for (const file of fs.readdirSync(srcDir).filter((f) => f.endsWith('.js')).sort()) {
    const rel = `src/${file}`;
    const content = fs.readFileSync(join(srcDir, file), 'utf8');

    if (/\.sort\(\s*\)/.test(content)) {
      issues.push({
        rule: 'javascript:S2871',
        file: rel,
        severity: 'MAJOR',
        message: 'Provide a compare function to Array.prototype.sort() to avoid lexicographical surprises.'
      });
    }
    if (/\bvar\s+\w+/.test(content)) {
      issues.push({
        rule: 'javascript:S3504',
        file: rel,
        severity: 'MINOR',
        message: 'Use let or const instead of var.'
      });
    }
    if (/JSON\.parse\(/.test(content) && !/try\s*\{/.test(content)) {
      issues.push({
        rule: 'javascript:S2486',
        file: rel,
        severity: 'MAJOR',
        message: 'Wrap JSON.parse in try/catch to prevent unhandled SyntaxError crashes.'
      });
    }
  }
  return issues;
}
