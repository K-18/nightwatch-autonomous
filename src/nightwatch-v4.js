import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function stripCodeFences(raw = '') {
  const trimmed = String(raw).trim();
  const match = trimmed.match(/^```(?:[a-zA-Z0-9_-]+)?\r?\n([\s\S]*?)\r?\n```$/);
  return match ? match[1] : trimmed;
}

export function computeUnifiedDiff(original = '', updated = '', relFile = 'file.js') {
  const origLines = String(original).split(/\r?\n/);
  const nextLines = String(updated).split(/\r?\n/);
  let added = 0;
  let removed = 0;
  const maxLen = Math.max(origLines.length, nextLines.length);
  const hunk = [];
  for (let i = 0; i < maxLen; i++) {
    const a = origLines[i];
    const b = nextLines[i];
    if (a === b) {
      if (a !== undefined) hunk.push(` ${a}`);
    } else {
      if (a !== undefined) { removed++; hunk.push(`-${a}`); }
      if (b !== undefined) { added++; hunk.push(`+${b}`); }
    }
  }
  return {
    added,
    removed,
    patch: [
      `--- a/${relFile}`,
      `+++ b/${relFile}`,
      ...hunk.slice(0, 120)
    ].join('\n')
  };
}

export function acquireFileLock(shiftDir, targetFile, owner = 'tirion-patch') {
  const lockFile = path.join(shiftDir, 'file-locks.json');
  let locks = {};
  try { locks = JSON.parse(fs.readFileSync(lockFile, 'utf8')); } catch {}
  const existing = locks[targetFile];
  if (existing && existing.owner !== owner && Date.now() - existing.acquiredAtMs < 300000) {
    return { ok: false, reason: `file_locked_by_${existing.owner}`, locks };
  }
  locks[targetFile] = { owner, acquiredAt: new Date().toISOString(), acquiredAtMs: Date.now() };
  fs.mkdirSync(shiftDir, { recursive: true });
  fs.writeFileSync(lockFile, JSON.stringify(locks, null, 2), 'utf8');
  return { ok: true, locks };
}

export function releaseFileLock(shiftDir, targetFile) {
  const lockFile = path.join(shiftDir, 'file-locks.json');
  try {
    const locks = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    delete locks[targetFile];
    fs.writeFileSync(lockFile, JSON.stringify(locks, null, 2), 'utf8');
  } catch {}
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

export function countOpenNightwatchBranches(targetDir) {
  try {
    const out = execFileSync(resolveGitBin(), ['branch', '--list', 'nightwatch/*'], { encoding: 'utf8', env: process.platform === 'win32' ? { PATH: 'C:\\Program Files\\Git\\cmd;C:\\Windows\\System32', SystemRoot: process.env.SystemRoot || 'C:\\Windows' } : { PATH: '/usr/local/bin:/usr/bin:/bin' } });
    return out.split(/\r?\n/).map(s => s.trim()).filter(Boolean).length;
  } catch {
    return 0;
  }
}

export async function applyOllamaRealPatch({ targetDir, targetFile, rule, message, model, baseUrl }) {
  const absPath = path.resolve(targetDir, targetFile);
  if (!fs.existsSync(absPath)) {
    return { ok: false, applied: false, reason: 'file_missing' };
  }
  const original = fs.readFileSync(absPath, 'utf8');
  let cleanBase = String(baseUrl || 'http://localhost:11434/v1');
  while (cleanBase.endsWith('/')) cleanBase = cleanBase.slice(0, -1);
  const endpoint = `${cleanBase}/chat/completions`;
  const startedAt = Date.now();

  const prompt = [
    `Rule: ${rule || 'quality'}`,
    `Issue: ${message || 'Fix code quality issue'}`,
    `File: ${targetFile}`,
    'Return ONLY the complete, valid updated file contents. No markdown fences, no explanation.',
    '--- FILE START ---',
    original,
    '--- FILE END ---'
  ].join('\n');

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: 'You are Tirion, an autonomous code repair engine. Output raw fixed source code only.' },
        { role: 'user', content: prompt }
      ]
    }),
    signal: AbortSignal.timeout(120000)
  });

  if (!resp.ok) {
    throw new Error(`Ollama HTTP ${resp.status}`);
  }
  const data = await resp.json();
  const rawContent = data?.choices?.[0]?.message?.content || '';
  const fixed = stripCodeFences(rawContent);

  if (!fixed || fixed.length < 4) {
    return { ok: false, applied: false, reason: 'empty_llm_output' };
  }
  if (fixed === original) {
    return { ok: true, applied: false, noOp: true, reason: 'already_clean', latencyMs: Date.now() - startedAt };
  }

  fs.writeFileSync(absPath, fixed.endsWith('\n') ? fixed : fixed + '\n', 'utf8');
  const diff = computeUnifiedDiff(original, fixed, targetFile);
  const evalMeta = data?.eval_count && data?.eval_duration
    ? Number((data.eval_count / (data.eval_duration / 1e9)).toFixed(1))
    : null;

  return {
    ok: true,
    applied: true,
    providerUsed: `ollama:${model}`,
    latencyMs: Date.now() - startedAt,
    tokensPerSec: evalMeta,
    diff
  };
}

export function buildReceiptHandover({ shiftId, meta, greenItems = [], yellowItems = [], redItems = [], refusedItems = [], attemptHistory = [], timeline = [] }) {
  const totalAttempts = attemptHistory.length || (greenItems.length + yellowItems.length + redItems.length);
  const completionRate = totalAttempts > 0 ? Math.round((greenItems.length / totalAttempts) * 100) : 0;
  const rollbackRate = totalAttempts > 0 ? Math.round((redItems.length / totalAttempts) * 100) : 0;
  const totalDiffLines = greenItems.reduce((sum, g) => sum + (g.diff?.added || 0) + (g.diff?.removed || 0), 0);
  const estMinutesSaved = greenItems.length * 18;

  const lines = [
    `# 60-Second Coffee Morning Handover ? \`${shiftId}\``,
    '',
    `- **Mode:** ${meta.mode || 'live'}`,
    `- **Stop Reason:** \`${meta.stopReason || 'COMPLETED_SHIFT'}\``,
    `- **Completion Rate:** ${completionRate}% | **Auto-Rollback Rate:** ${rollbackRate}% | **Diff Lines:** ${totalDiffLines} | **Est. Saved:** ~${estMinutesSaved} min`,
    `- **SonarQube Quality Gate (main):** ${meta.gate || 'UNCONFIGURED'} (rules weakened: \`false\`)`,
    '',
    `## Green ? Ready to Merge (${greenItems.length})`,
    ...(greenItems.length ? greenItems.map(g => [
      `- \`${g.targetFile}\` (${g.rule}) via ${g.providerUsed || 'primary_llm'} ? branch \`${g.branchName}\` (+${g.diff?.added || 0}/-${g.diff?.removed || 0})`,
      g.diff?.patch ? `  \`\`\`diff\n${g.diff.patch}\n  \`\`\`` : ''
    ].filter(Boolean).join('\n')) : ['- None']),
    '',
    `## Yellow ? Needs Human Decision (${yellowItems.length})`,
    ...(yellowItems.length ? yellowItems.map(y => `- \`${y.targetFile}\` (${y.rule}) ? ${y.reason}`) : ['- None']),
    '',
    `## Red ? Auto-Reverted Safely (${redItems.length})`,
    ...(redItems.length ? redItems.map(r => `- \`${r.targetFile}\` (${r.rule}) ? ${r.reason}`) : ['- None']),
    '',
    `## What I Refused to Touch (${refusedItems.length})`,
    ...(refusedItems.length ? refusedItems.map(x => `- \`${x.targetFile || 'workspace'}\` ? ${x.reason}`) : ['- None']),
    '',
    `## Attempt & Retry Ledger (${attemptHistory.length})`,
    ...(attemptHistory.length ? attemptHistory.map(a => `- Cycle ${a.cycle} \`${a.targetFile}\` [${a.outcome}] ${a.latencyMs ? `(${a.latencyMs}ms)` : ''} ? ${a.detail || ''}`) : ['- None']),
    '',
    '## Pull-the-Plug Resilience Timeline',
    ...(timeline.length ? timeline.map(t => `- ${t}`) : ['- Recorded in shift.log'])
  ];
  return lines.join('\n');
}
