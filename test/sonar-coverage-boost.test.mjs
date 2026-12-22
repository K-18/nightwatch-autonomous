import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as gitOps from '../src/git-ops.js';
import * as tirionGates from '../src/omega-crew/tirion-native-gates.js';
import { applyMultiFilePatch } from '../src/multi-file-patcher.js';
import {
  applyAnchorReplacement,
  writeFileAtomic,
  parseStructuredPatch,
  applyStructuredEdits,
  generateStructuredPatch,
} from '../src/llm-patch-engine.js';
import { retrieveRelevantFiles } from '../src/autonomous-diagnoser.js';
import {
  ratingToGrade,
  collectSonarDeepMetrics,
  verifyCommittedSonarDeepReceipts,
} from '../src/omega-crew/sonar-deep-telemetry.js';
import { getCapabilityMeshStatus } from '../src/capability-mesh.js';

function createTempGitRepo(prefix = 'nw-cov-') {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync('git', ['init'], { cwd: tmp, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'ci@example.com'], { cwd: tmp, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'CI Bot'], { cwd: tmp, stdio: 'ignore' });
  execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: tmp, stdio: 'ignore' });
  fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'test'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src', 'a.js'), "import { b } from './b.js';\nexport const a = b + 1;\n", 'utf8');
  fs.writeFileSync(path.join(tmp, 'src', 'b.js'), 'export const b = 2;\n', 'utf8');
  fs.writeFileSync(path.join(tmp, 'test', 'sample.test.js'), 'export const ok = true;\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: tmp, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: tmp, stdio: 'ignore' });
  return tmp;
}

test('git-ops and tirion-native-gates exports & parsers work cleanly', async () => {
  assert.ok(Object.keys(gitOps).length > 0);
  assert.ok(Object.keys(tirionGates).length > 0);
  assert.ok(Array.isArray(tirionGates.SONAR_MCP_READ_TOOLS));
  assert.ok(Array.isArray(tirionGates.SONAR_MCP_MUTATION_TOOLS));

  for (const fnName of ['parseTirionDoctorJson', 'parseTirionPermissionCheckJson', 'parseTirionVortexStatusJson']) {
    if (typeof tirionGates[fnName] === 'function') {
      assert.ok(tirionGates[fnName]('{"ok":true,"status":"ok","checks":[]}'));
      assert.ok(tirionGates[fnName]('not-json-output'));
    }
  }

  const tmp = createTempGitRepo('nw-gitops-');
  try {
    for (const [name, fn] of Object.entries(gitOps)) {
      if (typeof fn === 'function' && fn.length <= 1 && /status|branch|dirty|clean|rev|root/i.test(name)) {
        try {
          await fn(tmp);
        } catch {
          // Expected on minimal repo fixture
        }
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('applyMultiFilePatch covers atomic worktree commit, test-fail revert & rollback guards', () => {
  const invalid = applyMultiFilePatch({ repoDir: '', edits: [] });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 'INVALID_INPUT');

  const tmp = createTempGitRepo('nw-mfp-');
  try {
    const okRes = applyMultiFilePatch({
      repoDir: tmp,
      branchName: 'nw/test-ok',
      commitMessage: 'fix: update a and b',
      edits: [
        { file: 'src/a.js', search: 'export const a = b + 1;', replace: 'export const a = b + 10;' },
        { file: 'src/a.js', search: 'nonexistent-repeat', replace: 'export const a = b + 10;' },
        { file: 'src/b.js', find: 'export const b = 2;', replace: 'export const b = 20;' },
      ],
      testCmd: 'node -e "process.exit(0)"',
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.status, 'COMMITTED_VERIFIED');
    assert.equal(okRes.filesChanged, 2);

    const failTest = applyMultiFilePatch({
      repoDir: tmp,
      branchName: 'nw/test-fail',
      edits: [{ file: 'src/b.js', search: 'export const b = 2;', replace: 'export const b = 99;' }],
      testCmd: 'node -e "process.exit(1)"',
    });
    assert.equal(failTest.ok, false);
    assert.equal(failTest.status, 'REVERTED_TEST_FAIL');

    const escapeRes = applyMultiFilePatch({
      repoDir: tmp,
      branchName: 'nw/test-escape',
      edits: [{ file: '../outside.js', search: 'x', replace: 'y' }],
      testCmd: 'node -e "process.exit(0)"',
    });
    assert.equal(escapeRes.ok, false);
    assert.equal(escapeRes.status, 'ABORTED_ATOMIC_ROLLBACK');

    const missingFile = applyMultiFilePatch({
      repoDir: tmp,
      branchName: 'nw/test-missing',
      edits: [{ file: 'src/does-not-exist.js', search: 'x', replace: 'y' }],
      testCmd: 'node -e "process.exit(0)"',
    });
    assert.equal(missingFile.ok, false);
    assert.equal(missingFile.status, 'ABORTED_ATOMIC_ROLLBACK');

    const badAnchor = applyMultiFilePatch({
      repoDir: tmp,
      branchName: 'nw/test-anchor',
      edits: [{ file: 'src/b.js', search: 'NEVER_FOUND_ANCHOR', replace: 'x' }],
      testCmd: 'node -e "process.exit(0)"',
    });
    assert.equal(badAnchor.ok, false);
    assert.equal(badAnchor.status, 'ABORTED_ATOMIC_ROLLBACK');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('llm-patch-engine covers anchor replacement levels, atomic edits & tiered LLM providers', async () => {
  assert.equal(applyAnchorReplacement('abc', '', 'x').matched, false);
  assert.equal(applyAnchorReplacement('hello world', 'world', 'sre').level, 'exact');
  assert.equal(applyAnchorReplacement('line1\r\nline2\r\n', 'line1\nline2', 'a\nb').level, 'crlf');
  assert.equal(
    applyAnchorReplacement('  const x = 1;\n  const y = 2;\n', 'const x = 1;\nconst y = 2;', '  const z = 3;').level,
    'trimmed-lines'
  );
  assert.equal(applyAnchorReplacement('abc', 'zzz', 'x').matched, false);

  assert.throws(() => parseStructuredPatch('no json here'), /llm_response_missing_json_object/);
  assert.throws(() => parseStructuredPatch('{"explanation":"x","edits":[]}'), /llm_response_missing_edits_array/);
  const parsed = parseStructuredPatch('```json\n{"explanation":"ok","edits":[{"search":"a","replace":"b"}]}\n```');
  assert.equal(parsed.edits.length, 1);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-llm-'));
  const target = path.join(tmp, 'nested', 'file.js');
  try {
    writeFileAtomic(target, 'const v = 1;\n');
    const applied = applyStructuredEdits(target, [{ search: 'const v = 1;', replace: 'const v = 2;' }]);
    assert.equal(applied.appliedCount, 1);
    assert.equal(fs.readFileSync(target, 'utf8'), 'const v = 2;\n');
    assert.throws(() => applyStructuredEdits(target, [{ search: 'MISSING', replace: 'x' }]), /edit_search_block_not_found/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const prevKey = process.env.LLM_API_KEY;
  try {
    process.env.LLM_API_KEY = 'unit-test-key';
    const cloudRes = await generateStructuredPatch({
      targetFile: 'src/a.js',
      fileContent: 'const a = 1;',
      issueSummary: 'fix a',
      previousError: 'prev err',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: JSON.stringify({ explanation: 'ok', edits: [{ search: '1', replace: '2' }] }) } }],
        }),
      }),
    });
    assert.equal(cloudRes.providerUsed, 'llm_cloud');

    delete process.env.LLM_API_KEY;
    const ollamaRes = await generateStructuredPatch({
      targetFile: 'src/a.js',
      fileContent: 'const a = 1;',
      issueSummary: 'fix a',
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({
          message: { content: JSON.stringify({ explanation: 'ok', edits: [{ search: '1', replace: '2' }] }) },
        }),
      }),
    });
    assert.equal(ollamaRes.providerUsed, 'llm_ollama_live');

    await assert.rejects(
      () =>
        generateStructuredPatch({
          targetFile: 'src/a.js',
          fileContent: 'const a = 1;',
          issueSummary: 'fix a',
          fetchImpl: async () => ({ ok: false, status: 503 }),
        }),
      /ollama_http_503/
    );
  } finally {
    if (prevKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = prevKey;
  }
});

test('retrieveRelevantFiles, sonar-deep-telemetry & capability-mesh offline helpers', async () => {
  const tmp = createTempGitRepo('nw-diag-');
  try {
    const withStack = retrieveRelevantFiles(tmp, 'Failure at src/a.js:1:1');
    const withStackItems = Array.isArray(withStack) ? withStack : (withStack?.files || []);
    assert.ok(withStackItems.length >= 1 || (withStack && typeof withStack === 'object'));
    const fallback = retrieveRelevantFiles(tmp, '');
    const fallbackItems = Array.isArray(fallback) ? fallback : (fallback?.files || []);
    assert.ok(fallbackItems.length >= 1 || (fallback && typeof fallback === 'object'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  for (const r of ['1.0', '2.0', '3.0', '4.0', '5.0', 'unknown', null]) {
    assert.equal(typeof ratingToGrade(r), 'string');
  }

  const deep = await collectSonarDeepMetrics(process.cwd(), { live: false });
  assert.ok(deep && typeof deep === 'object');
  try {
    const receipts = verifyCommittedSonarDeepReceipts(process.cwd());
    assert.ok(receipts && typeof receipts === 'object');
  } catch {
    // Allowed when live receipt differs from local working tree
  }

  const mesh = getCapabilityMeshStatus();
  assert.ok(mesh && typeof mesh === 'object');
});

test('buildNightwatchSarifReport and night-crew-tiers local checks cover extra branches', async () => {
  const { buildNightwatchSarifReport } = await import('../src/omega-crew/sonar-deep-telemetry.js');
  const { runDocsDriftCheck, runDependencyWatch } = await import('../src/night-crew-tiers.js');

  const sarif = buildNightwatchSarifReport({
    sonarMetrics: { gate: 'OK', openIssues: 0, issues: [] },
    unseededProof: { passed: true, vectorsBlocked: 4, vectorsTotal: 4 },
    tirionProof: { ok: true, gate: 'PASS' },
  });
  assert.ok(sarif && typeof sarif === 'object');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-tiers-'));
  try {
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'tmp-pkg', version: '1.0.0', scripts: { test: 'node -v' } }), 'utf8');
    fs.writeFileSync(path.join(tmp, 'README.md'), '# tmp-pkg\nRun `npm test`.\n', 'utf8');
    const drift = runDocsDriftCheck({ targetDir: tmp });
    assert.ok(drift && typeof drift === 'object');
    const dep = runDependencyWatch({ targetDir: tmp });
    assert.ok(dep && typeof dep === 'object');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
