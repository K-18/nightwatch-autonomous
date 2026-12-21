import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDashboardServer } from '../src/dashboard.js';

test('Morning Broadsheet v3 serves clean UTF-8 HTML with Sprint 1-3 interactive controls & live APIs', async () => {
  const server = createDashboardServer(0);
  if (!server.listening) {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  try {
    const { port } = server.address();
    const base = 'http://127.0.0.1:' + port;

    const htmlRes = await fetch(base + '/morning');
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.equal(html.includes('ΓÇö'), false, 'HTML must not contain UTF-8 mojibake');
    for (const id of [
      'nwPolicyMeta',
      'nwRunEvalReplayBtn',
      'nwEvalReplayOutput',
      'nwRunAutopatchBtn',
      'nwCopyApplyBtn',
      'nwAutopatchDiff'
    ]) {
      assert.ok(html.includes(id), 'Expected Broadsheet v3 element id: ' + id);
    }

    const [polRes, apRes, evRes] = await Promise.all([
      fetch(base + '/api/omega/policy'),
      fetch(base + '/api/omega/sre-autopatch'),
      fetch(base + '/api/omega/eval-replay')
    ]);
    assert.equal(polRes.status, 200);
    assert.equal(apRes.status, 200);
    assert.equal(evRes.status, 200);

    const pol = await polRes.json();
    const ap = await apRes.json();
    const ev = await evRes.json();
    assert.equal(pol.loadedFromFile, true);
    assert.equal(ap.ok, true);
    assert.equal(ev.ok, true);

    const hm = JSON.parse(fs.readFileSync('docs/MORNING_HANDOVER.json', 'utf8'));
    assert.equal(hm.verdict?.rag, 'GREEN');
    assert.equal(hm.repoPolicy?.schemaVersion, 'nightwatch-policy-v1');
    assert.equal(hm.sreAutopatch?.ok, true);
    assert.equal(hm.omegaEvalReplay?.ok, true);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
