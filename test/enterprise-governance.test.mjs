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
  verifyLedgerIntegrity,
  enqueueRepoShift,
  listRepoQueue,
  buildEnterpriseStatus
} from '../src/enterprise-governance.js';

test('signOperatorToken and authenticateRequest enforce HMAC RBAC and token expiration', () => {
  const prevSecret = process.env.NIGHTWATCH_API_SECRET;
  try {
    process.env.NIGHTWATCH_API_SECRET = 'unit-test-secret-key';
    const adminToken = signOperatorToken('darshit', 'ADMIN', 'unit-test-secret-key', 300);
    const viewerToken = signOperatorToken('guest', 'VIEWER', 'unit-test-secret-key', 300);
    const expiredToken = signOperatorToken('darshit', 'ADMIN', 'unit-test-secret-key', -10);

    assert.equal(authenticateRequest({ headers: { authorization: `Bearer ${adminToken}` } }, 'ADMIN').ok, true);
    assert.equal(authenticateRequest({ headers: { authorization: `Bearer ${viewerToken}` } }, 'REVIEWER').ok, false);
    assert.equal(authenticateRequest({ headers: { authorization: `Bearer ${expiredToken}` } }, 'VIEWER').ok, false);
    assert.equal(authenticateRequest({ headers: { authorization: `Bearer ${adminToken}00` } }, 'VIEWER').ok, false);
  } finally {
    if (prevSecret === undefined) delete process.env.NIGHTWATCH_API_SECRET;
    else process.env.NIGHTWATCH_API_SECRET = prevSecret;
  }
});

test('evaluateCostCircuitBreaker trips cleanly and resists caller spend spoofing', () => {
  assert.equal(evaluateCostCircuitBreaker(0.42).tripped, false);
  assert.equal(evaluateCostCircuitBreaker(9.99).tripped, true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-cost-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'docs', 'MORNING_HANDOVER.json'), JSON.stringify({ costUsd: 9.5 }), 'utf8');
    const spoofed = enqueueRepoShift(tmpDir, { repo: 'K-18/nightwatch-autonomous', spentUsd: 0 });
    assert.equal(spoofed.ok, false);
    assert.equal(spoofed.breaker.tripped, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('durable decision ledger verifies SHA-256 chain and detects tampering', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-ent-test-'));
  try {
    const e1 = appendDurableDecision(tmpDir, { itemId: 'pr-1', action: 'APPROVE', note: 'LGTM' }, { operator: 'sre', role: 'ADMIN' });
    const e2 = appendDurableDecision(tmpDir, { itemId: 'pr-2', action: 'ROLLBACK', note: 'Revert' }, { operator: 'sre', role: 'ADMIN' });
    assert.equal(e2.prevHash, e1.hash);
    assert.equal(readDurableLedger(tmpDir).length, 2);
    assert.equal(verifyLedgerIntegrity(tmpDir).ok, true);

    const badRepo = enqueueRepoShift(tmpDir, { repo: 'not a valid repo!' });
    assert.equal(badRepo.ok, false);

    const goodRepo = enqueueRepoShift(tmpDir, { repo: 'K-18/nightwatch-autonomous', branch: 'main', priority: 'HIGH' });
    assert.equal(goodRepo.ok, true);
    assert.ok(listRepoQueue(tmpDir).some((j) => j.repo === 'K-18/nightwatch-autonomous'));

    const status = buildEnterpriseStatus(tmpDir);
    assert.equal(status.ok, true);
    assert.equal(status.ledgerIntegrity.ok, true);

    // Tamper with ledger file and confirm integrity check catches it
    const lp = path.join(tmpDir, '.nightwatch-state', 'decision-ledger.jsonl');
    const tampered = fs.readFileSync(lp, 'utf8').replace('LGTM', 'TAMPERED');
    fs.writeFileSync(lp, tampered, 'utf8');
    assert.equal(verifyLedgerIntegrity(tmpDir).ok, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});