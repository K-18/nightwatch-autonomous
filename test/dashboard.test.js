import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDashboardServer } from '../src/dashboard.js';

test('NightWatch Observatory v2 API endpoints & live sandbox proof', async () => {
  const runsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-dash-test-'));
  const doneDir = path.join(runsDir, 'shift-2026-12-18T00-00-00-000Z');
  const stopDir = path.join(runsDir, 'shift-2026-12-17T23-00-00-000Z');
  fs.mkdirSync(doneDir, { recursive: true });
  fs.mkdirSync(stopDir, { recursive: true });
  fs.writeFileSync(path.join(doneDir, 'shift.log'), '[2026-12-18T00:00:00.000Z] STARTED shift=s1 totalSteps=1\n[2026-12-18T00:00:01.000Z] FINISHED shift=s1 status=COMPLETED\n');
  fs.writeFileSync(path.join(doneDir, 'morning-report.html'), '<h1>Report OK</h1>');
  fs.writeFileSync(path.join(doneDir, 'MORNING_HANDOVER.md'), '# Handover OK');
  fs.writeFileSync(path.join(stopDir, 'shift.log'), '[2026-12-17T23:00:00.000Z] STARTED shift=s2 totalSteps=73\n');

  const server = createDashboardServer({ runsDir, port: 0 });
  await new Promise((r) => server.listen(0, r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const shiftsRes = await fetch(`${base}/api/shifts`).then((r) => r.json());
    assert.equal(shiftsRes.shifts.length, 2);
    const done = shiftsRes.shifts.find((s) => s.id === 'shift-2026-12-18T00-00-00-000Z');
    const stopped = shiftsRes.shifts.find((s) => s.id === 'shift-2026-12-17T23-00-00-000Z');
    assert.equal(done.status, 'COMPLETED');
    assert.equal(stopped.status, 'STOPPED');

    const detail = await fetch(`${base}/api/shift/${done.id}`).then((r) => r.json());
    assert.equal(detail.lines.length, 2);
    assert.match(detail.handover, /Handover OK/);

    const reportRes = await fetch(`${base}/report/${done.id}`);
    assert.equal(reportRes.status, 200);
    assert.match(await reportRes.text(), /Report OK/);

    const missingReport = await fetch(`${base}/report/${stopped.id}`);
    assert.equal(missingReport.status, 404);

    const sandbox = await fetch(`${base}/api/sandbox`, { method: 'POST' }).then((r) => r.json());
    assert.equal(sandbox.ok, true);
    assert.match(sandbox.diff, /toLowerCase/);
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(runsDir, { recursive: true, force: true });
  }
});
