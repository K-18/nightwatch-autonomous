import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildProvenanceCard, runCompetitionShift } from '../src/competition-runner.js';

describe('Competition Proof & Shift Runner', () => {
  it('builds a structured 4-proof provenance card with rollback command', () => {
    const card = buildProvenanceCard({
      branchName: 'nightwatch/fix-strings',
      commitSha: 'a1b2c3d',
      issue: { component: 'src/strings.js', rule: 'javascript:S2871', message: 'Normalize input' }
    });
    assert.ok(card.includes('1. Trigger:'));
    assert.ok(card.includes('2. Root Cause:'));
    assert.ok(card.includes('3. Behavioral & Verification Proof:'));
    assert.ok(card.includes('4. Rollback Command:'));
    assert.ok(card.includes('git revert a1b2c3d'));
  });

  it('produces proof, markdown, html, and sha-256 manifest in a competition run', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'nw-comp-'));
    try {
      mkdirSync(join(tempDir, 'src'), { recursive: true });
      writeFileSync(join(tempDir, 'src', 'strings.js'), 'export const norm = (s) => String(s ?? "").trim();\n', 'utf8');
      const repDir = join(tempDir, 'reports');

      const out = await runCompetitionShift({
        rootDir: tempDir,
        workspaceDir: tempDir,
        reportDir: repDir,
        targetFile: 'src/strings.js',
        dryRun: true
      });

      assert.equal(out.status, 'COMPLETED');
      assert.equal(existsSync(out.proofPath), true);
      assert.equal(existsSync(out.reportMdPath), true);
      assert.equal(existsSync(out.reportHtmlPath), true);
      assert.ok(out.manifest.digest);
      const md = readFileSync(out.reportMdPath, 'utf8');
      assert.ok(md.includes('What Went Wrong & Deferred'));
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
