import fs from 'node:fs';
import crypto from 'node:crypto';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

export function validatePatchSafety(filePath, beforeContent, afterContent, maxChangedLines = 40) {
  const syntax = spawnSync(process.execPath, ['--check', filePath], { encoding: 'utf8' });
  if (syntax.status !== 0) {
    return { ok: false, reason: 'syntax_check_failed', error: (syntax.stderr || '').trim() };
  }
  const beforeLines = String(beforeContent).split(/\r?\n/);
  const afterLines = String(afterContent).split(/\r?\n/);
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  let changed = 0;
  for (let i = 0; i < maxLen; i++) {
    if (beforeLines[i] !== afterLines[i]) changed++;
  }
  if (changed > maxChangedLines) {
    return { ok: false, reason: `blast_radius_exceeded_${changed}_of_${maxChangedLines}` };
  }
  return { ok: true, changedLines: changed };
}

export async function runWithSelfCorrection(attemptFn, validateFn, maxRetries = 1) {
  let feedback = '';
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const result = await attemptFn(feedback, attempt);
    const check = await validateFn(result);
    if (check.ok) {
      return { ok: true, attempts: attempt + 1, result, check };
    }
    feedback = check.error || check.reason || 'Validation failed';
  }
  return { ok: false, attempts: maxRetries + 1, lastFeedback: feedback };
}

function resolveGitBin() {
  if (process.platform === 'win32') {
    const candidates = [
      'C:\\Program Files\\Git\\cmd\\git.exe',
      'C:\\Program Files\\Git\\mingw64\\bin\\git.exe'
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
  }
  return '/usr/bin/git';
}

export async function runParallelPreflight({ targetDir, runsDir, ollamaUrl = 'http://localhost:11434/api/tags' }) {
  const started = Date.now();
  const [gitCheck, lockCheck, ollamaCheck] = await Promise.all([
    Promise.resolve().then(() => {
      const gitEnv = process.platform === 'win32'
        ? { PATH: 'C:\\Program Files\\Git\\cmd;C:\\Windows\\System32', SystemRoot: process.env.SystemRoot || 'C:\\Windows' }
        : { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: process.env.HOME || '/tmp' };
      const r = spawnSync(resolveGitBin(), ['-C', targetDir, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8', env: gitEnv });
      return { ok: r.status === 0 };
    }),
    Promise.resolve().then(() => {
      fs.mkdirSync(runsDir, { recursive: true });
      return { ok: true, lockExists: fs.existsSync(join(runsDir, '.nightwatch.lock')) };
    }),
    fetch(ollamaUrl, { signal: AbortSignal.timeout(1500) })
      .then((res) => ({ ok: res.ok, status: res.status }))
      .catch(() => ({ ok: false, status: 'unreachable' }))
  ]);
  return { durationMs: Date.now() - started, gitCheck, lockCheck, ollamaCheck };
}

export function buildBranchPrProof(rule, targetFile) {
  const safeRule = String(rule).replace(/[^a-zA-Z0-9_-]/g, '-');
  const branch = `nightwatch/fix-${safeRule}`;
  return {
    branch,
    diffCmd: `git diff main..${branch} -- ${targetFile}`,
    prCmd: `gh pr create --base main --head ${branch} --title "fix(${rule}): automated repair in ${targetFile}" --body "Verified by NightWatch Local Quality Gate & SHA-256 provenance."`
  };
}

export function writeShiftProvenance(shiftDir, payload) {
  fs.mkdirSync(shiftDir, { recursive: true });
  const canonical = JSON.stringify(payload, null, 2);
  const sha256 = crypto.createHash('sha256').update(canonical).digest('hex');
  const outPath = join(shiftDir, 'shift-proof.sha256.json');
  fs.writeFileSync(outPath, JSON.stringify({ sha256, generatedAt: new Date().toISOString(), payload }, null, 2), 'utf8');
  return { outPath, sha256 };
}


