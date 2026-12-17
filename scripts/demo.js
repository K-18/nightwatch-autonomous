import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createNightWatchMemory } from '../src/memory.js';
import { generateMorningHandover } from '../src/briefing.js';
import { resolveTargetWorkspace } from '../src/workspace.js';

const tempState = mkdtempSync(join(tmpdir(), 'nw-demo-'));
try {
  const ws = resolveTargetWorkspace({ hostRepoDir: process.cwd(), sonarToken: '' });
  const mem = createNightWatchMemory({ stateDir: tempState });
  await mem.recordCodebasePattern({
    pattern: 'Use Node built-in node:test and assert/strict with zero external test runners.',
    category: 'testing'
  });
  const lessonsSummary = await mem.getShiftLessonsSummary();

  const handover = generateMorningHandover({
    outputDir: join(process.cwd(), 'reports'),
    markdownPath: join(process.cwd(), 'MORNING_REPORT.md'),
    shiftId: 'demo-preview',
    entries: [{ timestamp: new Date().toISOString(), state: 'VERIFIED', summary: `Workspace: ${ws.mode}` }],
    branches: [{ branchName: 'nightwatch/fix-demo', verdict: 'SAFE_READY', summary: 'Demo dry-run preview generated.' }],
    lessonsSummary,
    ledgerVerified: true,
    skipAudio: process.platform !== 'win32'
  });

  console.log(JSON.stringify({ demo: true, workspace: ws.mode, ...handover }, null, 2));
} finally {
  rmSync(tempState, { recursive: true, force: true });
}
