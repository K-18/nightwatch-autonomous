import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { runChaosPullThePlugTest } from '../src/chaos.js';

const baseDir = mkdtempSync(join(tmpdir(), 'nw-chaos-cli-'));
try {
  const result = await runChaosPullThePlugTest({
    workspaceDir: join(baseDir, 'ws'),
    stateDir: join(baseDir, 'state'),
    killDelayMs: 150
  });
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) {
    process.exitCode = 1;
  }
} finally {
  rmSync(baseDir, { recursive: true, force: true });
}
