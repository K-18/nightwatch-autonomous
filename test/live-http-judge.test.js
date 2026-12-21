import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // Server still starting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

test('Tier 1 Live HTTP: Observatory serves verified tri-sponsor receipts and enforces review validation', async () => {
  const port = 43991;
  const baseUrl = `http://127.0.0.1:${port}`;
  const memPath = path.join(process.cwd(), 'memory', 'lessons.json');
  const hadMem = fs.existsSync(memPath);
  const prevMem = hadMem ? fs.readFileSync(memPath, 'utf8') : null;

  const child = spawn(process.execPath, ['src/dashboard.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), NIGHTWATCH_PORT: String(port) },
    stdio: 'ignore',
  });

  try {
    const ready = await waitForServer(`${baseUrl}/api/telemetry/tri-sponsor`);
    assert.equal(ready, true, 'Dashboard server failed to start');

    // 1. Live GET /api/telemetry/tri-sponsor
    const telRes = await fetch(`${baseUrl}/api/telemetry/tri-sponsor`);
    assert.equal(telRes.status, 200);
    const tel = await telRes.json();
    assert.equal(tel.sonar.verified, true);
    assert.equal(tel.omega.verified, true);
    assert.equal(tel.tirion.verified, true);

    // 2. Reject invalid decision (400)
    const badDec = await fetch(`${baseUrl}/api/control/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'HACK', targetFile: 'src/worker.js' }),
    });
    assert.equal(badDec.status, 400);

    // 3. Reject path traversal (400)
    const badPath = await fetch(`${baseUrl}/api/control/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision: 'REJECT', targetFile: '../../etc/passwd' }),
    });
    assert.equal(badPath.status, 400);

    // 4. Accept valid REJECT -> persists lesson to Omega memory
    const goodReq = await fetch(`${baseUrl}/api/control/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision: 'REJECT',
        targetFile: 'src/worker.js',
        rule: 'javascript:S2871',
        summary: 'Live HTTP judge verification',
      }),
    });
    assert.equal(goodReq.status, 200);
    const goodBody = await goodReq.json();
    assert.equal(goodBody.ok, true);
    assert.equal(goodBody.lesson.outcome, 'REVERTED');

    // 5. Live GET /api/verify/tamper-lab (6/6 cryptographic attacks caught)
    const labRes = await fetch(`${baseUrl}/api/verify/tamper-lab`);
    assert.equal(labRes.status, 200);
    const lab = await labRes.json();
    assert.equal(lab.allDefensesHeld, true);
    assert.equal(lab.caughtCount, 7);
    assert.equal(lab.totalAttacks, 7);

    // 6. Live standalone /morning broadsheet & POST /api/omega/simulate-adversarial
    const morningRes = await fetch(`${baseUrl}/morning`);
    assert.equal(morningRes.status, 200);
    const morningHtml = await morningRes.text();
    assert.ok(morningHtml.includes('The NightWatch Daily'));
    assert.ok(morningHtml.includes('Simulate Adversarial Attack'));

    const advRes = await fetch(`${baseUrl}/api/omega/simulate-adversarial`, { method: 'POST' });
    assert.equal(advRes.status, 200);
    const adv = await advRes.json();
    assert.equal(adv.workflowGraph.takenBranch, 'quarantine-guard');
    assert.equal(adv.tamperLab.caughtCount, 7);

    // 7. Live Practical Overnight SRE Backlog & Verified PR #2 Gate-Flip endpoints
    const sreRes = await fetch(`${baseUrl}/api/omega/sre-backlog`);
    assert.equal(sreRes.status, 200);
    const sre = await sreRes.json();
    assert.ok(sre.filesScanned >= 10);

    const pr2Res = await fetch(`${baseUrl}/api/proof/pr-gate-flip`);
    assert.equal(pr2Res.status, 200);
    const pr2 = await pr2Res.json();
    assert.equal(pr2.gateTransition, 'ERROR -> OK');

    // 8. Regression lock for /api/omega/native (prevents unbound repoRoot crash)
    const nativeRes = await fetch(`${baseUrl}/api/omega/native`);
    assert.equal(nativeRes.status, 200);
    const nativeJson = await nativeRes.json();
    assert.ok(nativeJson && typeof nativeJson === 'object');

    // 6. Live GET /api/omega/cycles (cross-joined cycle timeline + anchor audit)
    const cycRes = await fetch(`${baseUrl}/api/omega/cycles`);
    assert.equal(cycRes.status, 200);
    const cyc = await cycRes.json();
    assert.equal(cyc.ok, true);
    assert.equal(cyc.schemaVersion, 'nightwatch-cycle-timeline-v1');
    assert.ok(Array.isArray(cyc.cycles));
  } finally {
    child.kill();
    if (hadMem && prevMem !== null) {
      fs.writeFileSync(memPath, prevMem, 'utf8');
    } else if (!hadMem && fs.existsSync(memPath)) {
      fs.rmSync(memPath, { force: true });
    }
  }
});
