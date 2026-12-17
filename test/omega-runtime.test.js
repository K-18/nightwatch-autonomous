import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createNightWatchOmegaCrew,
  recordOmegaMemoryLesson,
  runOmegaTriageStep
} from '../src/omega-runtime.js';

describe('Real Omega SDK & Omega Memory Integration', () => {
  it('initializes 2 Omega agents and exports managed specs from @future-agi/omega-sdk', () => {
    const crew = createNightWatchOmegaCrew();
    assert.equal(crew.sdkLoaded, true);
    assert.equal(crew.memoryLoaded, true);
    assert.equal(crew.specs.length, 2);
  });

  it('runs Omega triage step and persists lessons with @future-agi/omega-memory metadata', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'nw-omega-'));
    try {
      const brief = await runOmegaTriageStep({
        issue: {
          rule: 'javascript:S2871',
          targetFile: 'src/strings.js',
          severity: 'HIGH',
          message: 'Provide a compare function to sort().'
        },
        dryRun: true
      });

      assert.equal(brief.agent, 'nightwatch-omega-triage');
      assert.equal(brief.handoffTo, 'tirion-patch');
      assert.ok(brief.runtime.startsWith('@future-agi/omega-sdk'));

      const memPath = join(dir, 'memory', 'lessons.json');
      const rec = recordOmegaMemoryLesson(memPath, {
        targetFile: 'src/strings.js',
        rule: 'javascript:S2871',
        outcome: 'REVERTED',
        reason: 'TEST_FAILED'
      });

      assert.equal(existsSync(memPath), true);
      assert.equal(rec.memoryBackend, 'Bm25MemoryBackend');
      const saved = JSON.parse(readFileSync(memPath, 'utf8'));
      assert.equal(saved.engine, '@future-agi/omega-memory');
      assert.equal(saved.lessons.length, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
