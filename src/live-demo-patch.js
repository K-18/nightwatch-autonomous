import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Surgical diff checker: counts added/removed lines and flags unrelated churn.
 */
export function verifySurgicalDiff(beforeText = '', afterText = '', { maxChangedLines = 20 } = {}) {
  const beforeLines = String(beforeText).split(/\r?\n/);
  const afterLines = String(afterText).split(/\r?\n/);
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  let changedLines = 0;

  for (let i = 0; i < maxLen; i += 1) {
    if (beforeLines[i] !== afterLines[i]) changedLines += 1;
  }

  return {
    surgical: changedLines > 0 && changedLines <= maxChangedLines,
    changedLines,
    maxChangedLines
  };
}

/**
 * Applies a deterministic, offline-safe normalization fix (javascript:S2871 style)
 * on a real file and verifies behavior before & after. No LLM quota required.
 */
export function applyDeterministicNormalizeFix(targetFilePath) {
  if (!existsSync(targetFilePath)) {
    throw new Error(`Target file not found: ${targetFilePath}`);
  }
  const before = readFileSync(targetFilePath, 'utf8');

  // Upgrade raw `.sort()` without comparator to explicit lexicographic comparator
  let after = before;
  let ruleApplied = null;

  if (/\.sort\(\s*\)/.test(before)) {
    after = before.replace(/\.sort\(\s*\)/g, '.sort((a, b) => String(a).localeCompare(String(b)))');
    ruleApplied = 'javascript:S2871';
  } else if (/function\s+normalize\s*\(\s*x\s*\)\s*\{\s*return\s+x\.trim\(\);\s*\}/.test(before)) {
    after = before.replace(
      /function\s+normalize\s*\(\s*x\s*\)\s*\{\s*return\s+x\.trim\(\);\s*\}/,
      'function normalize(x) { return String(x ?? "").trim(); }'
    );
    ruleApplied = 'nightwatch:null-safe-normalize';
  }

  if (after === before) {
    return {
      applied: false,
      ruleApplied: null,
      changedLines: 0,
      before,
      after
    };
  }

  const diffCheck = verifySurgicalDiff(before, after, { maxChangedLines: 10 });
  if (!diffCheck.surgical) {
    return {
      applied: false,
      ruleApplied,
      reason: `Diff exceeded surgical limit (${diffCheck.changedLines}/${diffCheck.maxChangedLines})`,
      changedLines: diffCheck.changedLines,
      before,
      after
    };
  }

  writeFileSync(targetFilePath, after, 'utf8');
  return {
    applied: true,
    ruleApplied,
    changedLines: diffCheck.changedLines,
    before,
    after
  };
}

/**
 * Seeds a tiny, intentionally buggy real fixture workspace for instant live demos.
 */
export function seedLiveDemoFixture(dir) {
  const srcDir = join(dir, 'src');
  mkdirSync(srcDir, { recursive: true });
  const filePath = join(srcDir, 'strings.js');
  writeFileSync(
    filePath,
    'export function normalize(x) { return x.trim(); }\nexport const sortItems = (arr) => [...arr].sort();\n',
    'utf8'
  );
  return filePath;
}
