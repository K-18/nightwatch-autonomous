import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  parseTirionDoctorJson,
  parseTirionPermissionCheckJson,
  runTirionMcpAntiCheatAudit,
  runTirionDoctorGate
} from '../src/omega-crew/tirion-native-gates.js';

test('AGENTS.md and .tirion/prompts contract exist under Tirion 32KB budget', () => {
  const agentsPath = path.resolve('AGENTS.md');
  assert.ok(fs.existsSync(agentsPath), 'AGENTS.md must exist at repo root');
  const size = fs.statSync(agentsPath).size;
  assert.ok(size > 200 && size < 32768, `AGENTS.md size (${size}) must stay within 32KB budget`);
  assert.ok(fs.existsSync(path.resolve('.tirion/prompts/nightwatch-fix.md')));
  assert.ok(fs.existsSync(path.resolve('.tirion/prompts/nightwatch-review.md')));
});

test('parseTirionPermissionCheckJson parses JSON and text decisions accurately', () => {
  assert.equal(parseTirionPermissionCheckJson('{"data":{"decision":"allow"}}').decision, 'allow');
  assert.equal(parseTirionPermissionCheckJson('{"decision":"ask"}').decision, 'ask');
  assert.equal(parseTirionPermissionCheckJson('{"decision":"deny"}').decision, 'deny');
  assert.equal(parseTirionPermissionCheckJson('Winning decision: allow').decision, 'allow');
  assert.equal(parseTirionPermissionCheckJson('Winning decision: ask').decision, 'ask');
});

test('parseTirionDoctorJson parses Tirion doctor schema v1 and rejects malformed input', () => {
  const ok = parseTirionDoctorJson(JSON.stringify({
    schema: 1,
    command: 'doctor.report',
    data: { version: '0.5.0.983', ok: true, failures: 0, warnings: 2, checks: [{ name: 'config', status: 'ok' }] }
  }));
  assert.equal(ok.ok, true);
  assert.equal(ok.version, '0.5.0.983');
  assert.equal(ok.checksPassed, 1);
  assert.equal(parseTirionDoctorJson('invalid').ok, false);
});

test('runTirionMcpAntiCheatAudit blocks Sonar issue-mutation tools and degrades cleanly without CLI', () => {
  const audit = runTirionMcpAntiCheatAudit(process.cwd());
  assert.equal(audit.ok, true, JSON.stringify(audit));
  assert.equal(audit.antiCheatEnforced, true);
  if (audit.available && audit.serverRegistered) {
    assert.equal(audit.allReadAllowed, true, 'Read-only Sonar MCP tools must be allowed');
    assert.equal(audit.allMutationsBlocked, true, 'Sonar mutation tools must be blocked');
  }
  const doc = runTirionDoctorGate(process.cwd());
  assert.equal(typeof doc.ok, 'boolean');
});
