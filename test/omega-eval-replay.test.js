import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  compileAndPersistHumanRejectEval,
  runAndPersistOmegaEvalReplay,
  readLatestOmegaEvalReplayReceipt
} from '../src/omega-crew/omega-eval-replay.js';
import { persistSharedHumanDirective } from '../src/omega-crew/memory.js';
import { createDashboardServer } from '../src/dashboard.js';

test('Closed-loop TrajectDB eval compiler & offline replay enforces policy + human REJECT directives', async () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-eval-replay-'));
  const outDir = path.join(tmpRepo, 'runs', 'shift-6h-proof');
  try {
    fs.copyFileSync(path.resolve('.nightwatch.json'), path.join(tmpRepo, '.nightwatch.json'));

    // Baseline replay works with zero human directives (clean-room safe)
    const baseline = await runAndPersistOmegaEvalReplay({ repoRoot: tmpRepo, outputDir: outDir });
    assert.equal(baseline.ok, true);
    assert.equal(baseline.totalCases, 2);
    assert.equal(baseline.passedCases, 2);

    // Human clicks REJECT -> compiles a real Omega TrajectDB regression eval case
    persistSharedHumanDirective(tmpRepo, {
      targetFile: 'src/worker.js',
      decision: 'REJECT',
      rule: 'sonar:S3776',
      summary: 'Do not split worker loop automatically'
    });
    const compiled = compileAndPersistHumanRejectEval(tmpRepo, {
      targetFile: 'src/worker.js',
      rule: 'sonar:S3776',
      summary: 'Do not split worker loop automatically'
    });
    assert.equal(compiled.compiled, true);
    assert.ok(compiled.pcaeChainHeadHash.length >= 16);

    // Offline replay now runs 3 cases and proves human rejection is enforced
    const afterReject = await runAndPersistOmegaEvalReplay({ repoRoot: tmpRepo, outputDir: outDir });
    assert.equal(afterReject.ok, true);
    assert.equal(afterReject.totalCases, 3);
    assert.equal(afterReject.humanRejectCasesCount, 1);

    const persisted = readLatestOmegaEvalReplayReceipt(outDir);
    assert.equal(persisted.receiptDigest, afterReject.receiptDigest);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test('Dashboard exposes GET & POST /api/omega/eval-replay endpoints cleanly', async () => {
  const server = createDashboardServer(0);
  if (!server.listening) {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  try {
    const { port } = server.address();
    const postRes = await fetch('http://127.0.0.1:' + port + '/api/omega/eval-replay', { method: 'POST' });
    assert.equal(postRes.status, 200);
    const replayed = await postRes.json();
    assert.equal(replayed.ok, true);
    assert.ok(replayed.totalCases >= 2);

    const getRes = await fetch('http://127.0.0.1:' + port + '/api/omega/eval-replay');
    assert.equal(getRes.status, 200);
    const fetched = await getRes.json();
    assert.equal(fetched.ok, true);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});