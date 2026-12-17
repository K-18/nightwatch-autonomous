import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findLatestIncompleteShift, runResumableShift } from '../src/pull-the-plug.js';

describe('Pull-the-Plug Crash Recovery & Persistent runs/ Ledger', () => {
  it('saves atomic checkpoints, survives a mid-run crash, and resumes at the exact next step', async () => {
    const runsDir = mkdtempSync(join(tmpdir(), 'nw-plug-'));
    const steps = [
      { id: 'step-1', agent: 'omega-triage' },
      { id: 'step-2', agent: 'tirion-patcher' },
      { id: 'step-3', agent: 'sonarqube-gate' },
      { id: 'step-4', agent: 'morning-report' }
    ];

    try {
      // Run 1: Crash hard right before step-3 completes (simulating Ctrl+C / terminal kill)
      await assert.rejects(
        () =>
          runResumableShift({
            runsDir,
            shiftId: 'demo-plug-test',
            steps,
            executeStepFn: async (step) => {
              if (step.id === 'step-3') {
                throw new Error('SIMULATED_POWER_LOSS');
              }
              return { ok: true, agent: step.agent };
            }
          }),
        /SIMULATED_POWER_LOSS/
      );

      // Verify auto-discovery finds the incomplete shift
      const incomplete = findLatestIncompleteShift(runsDir);
      assert.equal(incomplete?.shiftId, 'demo-plug-test');
      assert.deepEqual(incomplete?.checkpoint.completedStepIds, ['step-1', 'step-2']);

      // Run 2: Auto-resume from disk without repeating step-1 or step-2
      const resumed = await runResumableShift({
        runsDir,
        autoResume: true,
        steps,
        executeStepFn: async (step) => ({ ok: true, agent: step.agent })
      });

      assert.equal(resumed.shiftId, 'demo-plug-test');
      assert.equal(resumed.resumed, true);
      assert.equal(resumed.restartsCount, 1);
      assert.deepEqual(resumed.executedThisRun, ['step-3', 'step-4']);
      assert.deepEqual(resumed.completedStepIds, ['step-1', 'step-2', 'step-3', 'step-4']);
      assert.equal(resumed.status, 'COMPLETED');
      assert.equal(existsSync(resumed.logPath), true);

      const logText = readFileSync(resumed.logPath, 'utf8');
      assert.ok(logText.includes('RESUMED shift=demo-plug-test restart=#1 completed=2/4'));
      assert.ok(logText.includes('SKIPPED step=step-1'));
      assert.ok(logText.includes('SKIPPED step=step-2'));
      assert.ok(logText.includes('FINISHED shift=demo-plug-test status=COMPLETED'));
    } finally {
      rmSync(runsDir, { recursive: true, force: true });
    }
  });
});
