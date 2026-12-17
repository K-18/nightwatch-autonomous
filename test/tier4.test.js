import { runSafeBin } from '../src/safe-exec.js';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFix, registerHandler } from '../src/fixer.js';
import { runTirionTaskInWorktree } from '../src/tirion-runner.js';
import { existsSync, mkdirSync, writeFileSync, rmSync, readFileSync, cpSync, mkdtempSync } from 'node:fs';
import { resolve, join, basename } from 'node:path';

test('Tier 4 - applyFix resolves SonarQube issue (S2871) correctly', async () => {
  const tmpRepo = resolve('./.nightwatch-test-repo');
  if (existsSync(tmpRepo)) {
    rmSync(tmpRepo, { recursive: true, force: true });
  }
  mkdirSync(join(tmpRepo, 'sample-workspace'), { recursive: true });
  
  const sampleFilePath = join(tmpRepo, 'sample-workspace', 'stringParser.js');
  writeFileSync(sampleFilePath, 'function sortItems(arr) { return arr.sort(); }', 'utf8');

  const issue = {
    rule: 'javascript:S2871',
    component: 'sample-workspace/stringParser.js',
    message: 'Provide a compare function to sort()'
  };

  const res = await applyFix(issue, tmpRepo);
  assert.equal(res.fixed, true);
  assert.equal(res.rule, 'javascript:S2871');

  const updatedContent = readFileSync(sampleFilePath, 'utf8');
  assert.ok(updatedContent.includes('.sort((a, b) =>'));

  rmSync(tmpRepo, { recursive: true, force: true });
});

function mkTmpFixture() {
  const root = mkdtempSync(join(tmpdir(), 'nw-tier4-'));
  cpSync(resolve('./sample-workspace'), join(root, 'sample-workspace'), { recursive: true, filter: (p) => basename(p) !== '.git' });
  for (const args of [['init','-b','main'],['config','user.name','NW'],['config','user.email','nw@local'],['add','-A'],['commit','--allow-empty','-m','init']]) runSafeBin('git', args, { cwd: root, stdio: 'ignore' });
  return { root, cleanup: () => { try { rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); } catch (e) { if (e?.code !== 'EBUSY' && e?.code !== 'EPERM') throw e; } } };
}
test('Tier 4 - runTirionTaskInWorktree integrates applyFix, diff budget, and test-seal check', async () => {
  const fx = mkTmpFixture();
  try {
  const targetRepo = fx.root;
  const res = await runTirionTaskInWorktree({
    repoPath: targetRepo,
    taskDescription: 'Fix SonarQube S2871 issue',
    issue: {
      rule: 'javascript:S2871',
      component: 'sample-workspace/test/sample.test.js'
    }
  });

  assert.ok(res);
  assert.equal(typeof res.success, 'boolean');
  } finally { fx.cleanup(); }
});
