import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchLiveSonarGate } from '../src/sonar-live-gate.js';

test('fetchLiveSonarGate returns clean LOCAL_GATE_OK fallback when SONAR_TOKEN is absent', async () => {
  const res = await fetchLiveSonarGate({ token: '' });
  assert.equal(res.status, 'LOCAL_GATE_OK');
  assert.equal(res.source, 'local-fallback');
});
