import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { buildDeepUiState, handleUiDeepRequest } from '../src/ui-deep-bridge.js';

test('buildDeepUiState hydrates real Merkle, workflow, diffs and enterprise status', () => {
  const state = buildDeepUiState(process.cwd());
  assert.equal(state.ok, true);
  assert.ok(state.merkle.leafCount >= 35);
  assert.ok(state.workflow.nodes.length >= 6);
  assert.ok(state.diffs.length >= 2);
  assert.equal(state.enterprise.ok, true);
});

test('handleUiDeepRequest serves allowlisted assets, blocks traversal and enforces RBAC', async () => {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (handleUiDeepRequest(req, res, url, process.cwd())) return;
    res.writeHead(404);
    res.end('Not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const asset = await fetch(base + '/assets/nightwatch-featherlight.js');
    assert.equal(asset.status, 200);

    const traversal = await fetch(base + '/assets/..%2Fpackage.json');
    assert.equal(traversal.status, 404);

    const deny = await fetch(base + '/api/ui/decision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-NightWatch-Role': 'VIEWER' },
      body: JSON.stringify({ itemId: 'unit-test', action: 'ROLLBACK' })
    });
    assert.equal(deny.status, 403);
  } finally {
    server.close();
  }
});