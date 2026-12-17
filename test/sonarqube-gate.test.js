import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pollComputeEngineTask, verifyQualityGateForMerge } from '../src/sonarqube.js';

describe('SonarQube Compute Engine Polling & Quality Gate Merge Blocking', () => {
  it('polls /api/ce/task until SUCCESS and allows merge when Quality Gate is OK', async () => {
    let ceCalls = 0;
    const mockFetch = async (url) => {
      if (url.includes('/api/ce/task')) {
        ceCalls += 1;
        const status = ceCalls < 2 ? 'IN_PROGRESS' : 'SUCCESS';
        return { ok: true, json: async () => ({ task: { status, analysisId: 'AX-123' } }) };
      }
      if (url.includes('/api/qualitygates/project_status')) {
        return { ok: true, json: async () => ({ projectStatus: { status: 'OK', conditions: [] } }) };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const res = await verifyQualityGateForMerge({
      taskId: 'ce-task-1',
      projectKey: 'k-18_nightwatch',
      token: 'test-token',
      pollIntervalMs: 5,
      fetchImpl: mockFetch
    });

    assert.equal(ceCalls, 2);
    assert.equal(res.allowedToMerge, true);
    assert.equal(res.ceResult.status, 'SUCCESS');
    assert.equal(res.gateResult.status, 'OK');
  });

  it('blocks merge when Quality Gate returns ERROR', async () => {
    const mockFetch = async () => ({
      ok: true,
      json: async () => ({ projectStatus: { status: 'ERROR', conditions: [{ metricKey: 'new_bugs', status: 'ERROR' }] } })
    });

    const res = await verifyQualityGateForMerge({
      projectKey: 'k-18_nightwatch',
      token: 'test-token',
      fetchImpl: mockFetch
    });

    assert.equal(res.allowedToMerge, false);
    assert.match(res.reason, /Merge blocked/);
  });

  it('aborts hung Compute Engine polling cleanly on timeout', async () => {
    const hangingFetch = (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason || new Error('Aborted')));
    });

    const res = await pollComputeEngineTask('ce-hang', {
      token: 'test-token',
      timeoutMs: 30,
      fetchImpl: hangingFetch
    });

    assert.equal(res.completed, false);
    assert.equal(res.status, 'TIMEOUT');
  });
});
