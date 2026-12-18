import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

/**
 * Selects only the test files impacted by a set of changed source files.
 * Falls back to fast guardrail tests so worktrees verify in ~2s instead of 200s.
 * @param {string} worktreePath
 * @param {string[]} changedFiles
 * @returns {string[]}
 */
export function selectTargetedTests(worktreePath, changedFiles = []) {
  const testDir = join(worktreePath, 'test');
  if (!existsSync(testDir)) return [];

  const allTests = readdirSync(testDir)
    .filter((f) => f.endsWith('.test.js') || f.endsWith('.test.mjs'))
    .sort((a, b) => a.localeCompare(b));

  const stems = changedFiles
    .map((f) => basename(String(f)).replace(/\.(js|mjs|ts)$/, '').toLowerCase())
    .filter(Boolean);

  const matched = new Set();
  for (const t of allTests) {
    const lower = t.toLowerCase();
    for (const stem of stems) {
      const token = stem.split('-')[0];
      if (lower.includes(stem) || (token.length >= 4 && lower.includes(token))) {
        matched.add(join('test', t));
      }
    }
  }

  if (matched.size === 0) {
    const fastDefaults = [
      'tirion-hardening.test.js',
      'omega-lifecycle.test.js',
      'tri-sponsor-integration.test.js',
    ];
    for (const d of fastDefaults) {
      if (allTests.includes(d)) matched.add(join('test', d));
    }
  }

  return Array.from(matched).sort((a, b) => a.localeCompare(b));
}