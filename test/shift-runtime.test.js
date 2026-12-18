import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createShiftRuntime } from '../src/shift-runtime.js';

test('createShiftRuntime persists cycles, survives crash/resume, and merges audit table into handover', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-runtime-'));
  const rt1 = createShiftRuntime({ runsDir: tmpDir, shiftId: 'shift-01', mode: 'live' });

  const c1 = rt1.recordCycle({
    cycle: 1,
    omegaTargets: [{ file: 'src/a.js', rule: 'S4036', priority: 'high' }],
    tirionResults: [{ file: 'src/a.js', status: 'APPLIED' }],
    sonarBefore: { status: 'ERROR' },
    sonarAfter: { status: 'OK' }
  });
  assert.equal(c1.cycle, 1);

  // Simulate pull-the-plug crash and fresh runtime resuming from disk
  const rt2 = createShiftRuntime({ runsDir: tmpDir, shiftId: 'shift-01', mode: 'live' });
  const c2 = rt2.recordCycle({
    resumedFromCheckpoint: true,
    fallbackUsed: 'ollama-local',
    tirionResults: [{ file: 'src/b.js', status: 'REVERTED', reason: 'test failed' }],
    sonarBefore: { status: 'OK' },
    sonarAfter: { status: 'OK' }
  });
  assert.equal(c2.parentCycle, 1);
  assert.equal(c2.resumedFromCheckpoint, true);

  const out = rt2.writeHandover({
    qualityGate: 'OK',
    durationLabel: '6h 00m',
    restarts: 1,
    sha256: 'deadbeef',
    fixed: [{ file: 'src/a.js', rule: 'S4036' }],
    reverted: [{ file: 'src/b.js', rule: 'S1', reason: 'test failed' }]
  });

  const md = fs.readFileSync(out.handoverPath, 'utf8');
  assert.ok(md.includes('Omega -> Tirion -> Sonar Cycle Audit'));
  assert.ok(md.includes(c1.checkpointHash));
  assert.ok(md.includes(c2.checkpointHash));
  assert.ok(!md.includes('â€”'));
});
