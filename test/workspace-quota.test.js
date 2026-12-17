import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveTargetWorkspace } from '../src/workspace.js';
import { createQuotaCircuitBreaker } from '../src/quota-guard.js';

describe('Workspace Target Resolution & 20% Quota Circuit Breaker', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'nw-wq-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('falls back to ./sample-workspace when external target or token is absent', () => {
    const sampleDir = join(tempDir, 'sample-workspace');
    const res = resolveTargetWorkspace({
      hostRepoDir: tempDir,
      sampleWorkspaceDir: sampleDir,
      argv: [],
      env: {},
      sonarToken: ''
    });

    assert.equal(res.usedFallback, true);
    assert.equal(res.mode, 'sample-workspace');
    assert.equal(existsSync(join(sampleDir, 'src', 'strings.js')), true);
  });

  it('engages Local-Only Maintenance Mode below 20% hourly headroom and writes STATUS.md', () => {
    const statusPath = join(tempDir, 'STATUS.md');
    const breaker = createQuotaCircuitBreaker({
      hourlyBudget: 100,
      thresholdRatio: 0.2,
      statusFile: statusPath
    });

    breaker.recordUsage(85); // 15% remaining (< 20%)
    const status = breaker.writeStatusReport();

    assert.equal(status.maintenanceMode, true);
    assert.equal(status.statusLine, 'Adaptive throttle engaged - 0 tokens wasted');
    const md = readFileSync(statusPath, 'utf8');
    assert.match(md, /Adaptive throttle engaged - 0 tokens wasted/);
    assert.match(md, /Local-Only Maintenance Mode/);
  });
});
