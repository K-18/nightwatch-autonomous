import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function checkJsSyntax(fullPath) {
  const res = spawnSync(process.execPath, ['--check', fullPath], { encoding: 'utf8' });
  if (res.status === 0) return res;

  const errText = `${res.stderr || ''}\n${res.stdout || ''}`;
  if (/Unexpected token 'export'|Cannot use import statement outside a module/i.test(errText)) {
    const tmpDir = fs.mkdtempSync(join(os.tmpdir(), 'nw-syntax-'));
    const tmpFile = join(tmpDir, 'check.mjs');
    try {
      fs.copyFileSync(fullPath, tmpFile);
      return spawnSync(process.execPath, ['--check', tmpFile], { encoding: 'utf8' });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  return res;
}

export function runLocalQualityGate(targetDir) {
  const srcDir = join(targetDir, 'src');
  const checkedFiles = [];

  if (fs.existsSync(srcDir)) {
    for (const file of fs.readdirSync(srcDir).filter((f) => f.endsWith('.js'))) {
      const fullPath = join(srcDir, file);
      const res = checkJsSyntax(fullPath);
      if (res.status !== 0) {
        return {
          qualityGate: 'LOCAL_GATE_FAIL',
          rulesWeakened: false,
          reason: `syntax_error_in_${file}`,
          details: (res.stderr || res.stdout || '').trim().slice(0, 300)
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