import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runDocsDriftPatrol } from '../src/omega-crew/overnight-patrol.js';
import { buildNightShiftConfessions, renderMorningComicSvg, escapeXml } from '../src/omega-crew/morning-comic.js';

test('Overnight Docs-Drift Patrol verifies live README commands against package.json and catches missing scripts', () => {
  const live = runDocsDriftPatrol(process.cwd());
  assert.equal(live.ok, true, `Unexpected README script drift: ${JSON.stringify(live.missingScripts)}`);
  assert.ok(live.checkedCommands >= 5);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-drift-'));
  try {
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ scripts: { test: 'node --test' } }), 'utf8');
    fs.writeFileSync(path.join(tmp, 'README.md'), 'Run `npm run test` and `npm run ghost:script`.\n', 'utf8');
    const drifted = runDocsDriftPatrol(tmp);
    assert.equal(drifted.ok, false);
    assert.deepEqual(drifted.missingScripts, ['ghost:script']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('4-Panel Morning Comic SVG renders valid XML from live shift metrics and escapes untrusted characters', () => {
  const confessions = buildNightShiftConfessions({
    shift: { totalCycles: 25, passedCycles: 25, restarts: 1, durationHours: 6.12 },
    sonar: { gate: 'OK', openIssues: 0 },
    patrol: { ok: true, checkedCommands: 10, driftCount: 0 }
  });
  assert.ok(confessions.length >= 3);
  assert.ok(confessions[0].includes('1 real mid-shift process kill'));

  const svg = renderMorningComicSvg({
    shift: { totalCycles: 25, passedCycles: 25, restarts: 1, durationHours: 6.12 },
    sonar: { gate: 'OK', openIssues: 0 },
    merkleRoot: 'abcdef1234567890',
    patrol: { ok: true, checkedCommands: 10, driftCount: 0 },
    confessions: ['Caught <script> & "quotes" honestly']
  });
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('PANEL 1'));
  assert.ok(svg.includes('PANEL 4'));
  assert.ok(svg.includes('&lt;script&gt; &amp; &quot;quotes&quot;'));
  assert.equal(escapeXml('<a&b>'), '&lt;a&amp;b&gt;');
});
