import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { runNightWatchShift } from '../src/shift.js';

const tempState = mkdtempSync(join(tmpdir(), 'nw-shift-'));
try {
  const result = await runNightWatchShift({
    hostRepoDir: process.cwd(),
    stateDir: tempState,
    skipAudio: process.platform !== 'win32'
  });
  console.log(JSON.stringify({
    shiftId: result.shiftId,
    workspaceMode: result.workspace.mode,
    ledgerValid: result.ledgerValid,
    branches: result.branches,
    whatWentWrong: result.whatWentWrong,
    deferredItems: result.deferredItems,
    handover: result.handover
  }, null, 2));
} finally {
  rmSync(tempState, { recursive: true, force: true });
}
