import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getOmegaNativeTelemetry, createNightwatchOmegaWorkflow } from '../src/omega-native-engine.js';
import { OmegaCrewMemory } from '../src/omega-crew/memory.js';
import { runOrResumeCycleWorkflow } from '../src/omega-crew/workflow.js';
import { getOmegaCrewDescriptor } from '../src/omega-crew/state-authority.js';

const telemetry = getOmegaNativeTelemetry();
const workflow = createNightwatchOmegaWorkflow({ shiftId: 'verify-native' });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-verify-crew-'));
let crewSmoke;
try {
  const wfRes = await runOrResumeCycleWorkflow({
    cycle: 1,
    threadId: 'verify-native-crew-cycle-1',
    targetRepo: process.cwd(),
    runLiveRepair: false,
    crewMemory: new OmegaCrewMemory(path.join(tmp, 'omega-memory.json')),
    workflowStorePath: path.join(tmp, 'omega-workflow-runs.json'),
    adapters: {
      pollLiveSonar: async () => ({ ok: true, gate: 'OK', openIssues: 0, durationMs: 1 }),
      inspectTargetRepo: (repoDir) => ({ ok: true, targetRepo: repoDir, dirtyFiles: 0, durationMs: 1 }),
      runNodeScript: async (scriptRelPath) => ({ ok: true, status: 0, durationMs: 1, summary: 'verified:' + scriptRelPath })
    }
  });
  if (wfRes.status !== 'succeeded' || !wfRes.handoff?.ok) {
    throw new Error('Native Omega 5-agent crew smoke failed: ' + JSON.stringify(wfRes));
  }
  crewSmoke = {
    ...getOmegaCrewDescriptor(),
    smokeRunId: wfRes.runId,
    status: wfRes.status,
    stepCount: wfRes.stepCount,
    checkpointCount: wfRes.checkpointCount,
    handoffOk: wfRes.handoff.ok,
    memoryBackend: wfRes.handoff.memStats?.backend || 'unknown'
  };
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(JSON.stringify({ telemetry, workflow, nativeCrew: crewSmoke }, null, 2));
