import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runTwoAgentNightShiftHandoff } from '../src/agent-handoff.js';

describe('2-Agent Omega -> Tirion -> SonarQube Handoff', () => {
  it('runs the full 4-step handoff and generates a plain-English MORNING_HANDOVER.md', async () => {
    const runsDir = mkdtempSync(join(tmpdir(), 'nw-handoff-'));
    try {
      const res = await runTwoAgentNightShiftHandoff({
        runsDir,
        shiftId: 'handoff-demo-1',
        issue: {
          rule: 'javascript:S2871',
          targetFile: 'src/strings.js',
          severity: 'HIGH',
          message: 'Provide a compare function to Array.prototype.sort.'
        }
      });

      assert.equal(res.status, 'COMPLETED');
      assert.deepEqual(res.completedStepIds, [
        'omega-triage',
        'tirion-patch',
        'sonarqube-gate',
        'morning-handover'
      ]);

      const handoverPath = join(runsDir, 'handoff-demo-1', 'MORNING_HANDOVER.md');
      assert.equal(existsSync(handoverPath), true);
      const md = readFileSync(handoverPath, 'utf8');
      assert.ok(md.includes('What Happened While You Slept'));
      assert.ok(md.includes('Agent 1 (Omega Triage)'));
      assert.ok(md.includes('Agent 2 (Tirion Patch)'));
      assert.ok(md.includes('rules weakened: `false`'));
    } finally {
      rmSync(runsDir, { recursive: true, force: true });
    }
  });
});
