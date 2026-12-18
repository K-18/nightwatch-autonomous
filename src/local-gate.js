import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function checkJsSyntax(fullPath) {
  const source = fs.readFileSync(fullPath, 'utf8');
  const looksLikeEsm = source.split(/\r?\n/).some((line) => {
    const trimmed = line.trimStart();
    return /^(?:import|export)(?:\s|[{'"{*]|$)/.test(trimmed);
  });

  if (looksLikeEsm) {
    const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'nw-syntax-'));
    const tmpFile = join(tmpDir, 'check.mjs');
    try {
      fs.writeFileSync(tmpFile, source, 'utf8');
      return spawnSync(process.execPath, ['--check', tmpFile], { encoding: 'utf8' });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  return spawnSync(process.execPath, ['--check', fullPath], { encoding: 'utf8' });
}

export function runLocalQualityGate(targetDir) {
  const srcDir = join(targetDir, 'src');
  const checkedFiles = [];

  if (fs.existsSync(srcDir)) {
    for (const file of fs.readdirSync(srcDir).filter((f) => f.endsWith('.js'))) {
      const fullPath = join(srcDir, file);
      const res = checkJsSyntax(fullPath);
      const stderr = res.stderr || '';
      if (res.error || res.status !== 0 || /SyntaxError:/i.test(stderr)) {
        return {
          qualityGate: 'LOCAL_GATE_FAIL',
          rulesWeakened: false,
          reason: `syntax_error_in_${file}`,
          details: (res.error?.message || stderr || res.stdout || '').trim().slice(0, 300)
        };
      }
      checkedFiles.push(file);
    }
  }

  const pkgPath = join(targetDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg?.scripts?.test) {
        const testRes = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test'], {
          cwd: targetDir,
          encoding: 'utf8',
          timeout: 60000
        });
        if (testRes.status !== 0) {
          return {
            qualityGate: 'LOCAL_GATE_FAIL',
            rulesWeakened: false,
            reason: 'target_tests_failed',
            details: (testRes.stderr || testRes.stdout || '').trim().slice(0, 300)
          };
        }
      }
    } catch (err) {
      return { qualityGate: 'LOCAL_GATE_FAIL', rulesWeakened: false, reason: err.message };
    }
  }

  return {
    qualityGate: 'LOCAL_GATE_OK',
    rulesWeakened: false,
    checkedFiles
  };
}