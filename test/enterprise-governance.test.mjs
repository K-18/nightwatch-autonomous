import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  signOperatorToken,
  authenticateRequest,
  evaluateCostCircuitBreaker,
  appendDurableDecision,
  readDurableLedger,
  enqueueRepoShift,
  listRepoQueue,
  buildEnterpriseStatus
} from '../src/enterprise-governance.js';

test('signOperatorToken and authenticateRequest enforce HMAC RBAC', () => {
  const prevSecret = process.env.NIGHTWATCH_API_SECRET;
  try {
    process.env.NIGHTWATCH_API_SECRET = 'unit-test-secret-key';
    const adminToken = signOperatorToken('darshit', 'ADMIN', 'unit-test-secret-key');
    const viewerToken = signOperatorToken('guest', 'VIEWER', 'unit-test-secret-key');

    const okAdmin = authenticateRequest({ headers: { authorization: `Bearer ${adminToken}` } }, 'ADMIN');
    assert.equal(okAdmin.ok, true);
    assert.equal(okAdmin.role, 'ADMIN');

    const denyViewer = authenticateRequest({ headers: { authorization: `Bearer ${viewerToken}` } }, 'REVIEWER');
    assert.equal(denyViewer.ok, false);

    const denyBadSig = authenticateRequest({ headers: { authorization: `Bearer ${adminToken}00` } }, 'VIEWER');
    assert.equal(denyBadSig.ok, false);
  } finally {
    if (prevSecret === undefined) delete process.env.NIGHTWATCH_API_SECRET;
    else process.env.NIGHTWATCH_API_SECRET = prevSecret;
  }
});

test('evaluateCostCircuitBreaker trips cleanly at or above cap', () => {
  const healthy = evaluateCostCircuitBreaker(0.42);
  assert.equal(healthy.tripped, false);
  assert.equal(healthy.state, 'CLOSED_HEALTHY');

  const tripped = evaluateCostCircuitBreaker(9.99);
  assert.equal(tripped.tripped, true);
  assert.equal(tripped.state, 'OPEN_HALTED');
});

test('durable decision ledger and multi-repo queue persist cleanly in isolated dir', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-ent-test-'));
  try {
    const e1 = appendDurableDecision(tmpDir, { itemId: 'pr-1', action: 'APPROVE', note: 'LGTM' }, { operator: 'sre', role: 'ADMIN' });
    const e2 = appendDurableDecision(tmpDir, { itemId: 'pr-2', action: 'ROLLBACK', note: 'Revert' }, { operator: 'sre', role: 'ADMIN' });
    assert.equal(e2.prevHash, e1.hash);
    assert.equal(readDurableLedger(tmpDir).length, 2);

    const badRepo = enqueueRepoShift(tmpDir, { repo: 'not a valid repo!' });
    assert.equal(badRepo.ok, false);

    const goodRepo = enqueueRepoShift(tmpDir, { repo: 'K-18/nightwatch-autonomous', branch: 'main', priority: 'HIGH' });
    assert.equal(goodRepo.ok, true);
    assert.ok(listRepoQueue(tmpDir).some((j) => j.repo === 'K-18/nightwatch-autonomous'));

    const status = buildEnterpriseStatus(tmpDir);
    assert.equal(status.ok, true);
    assert.equal(status.ledgerCount, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});