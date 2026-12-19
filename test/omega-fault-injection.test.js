import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  createOmega,
  defineWorkflow,
  toolStep,
  tool,
  FileWorkflowRunStore,
  FileDurableRunStore,
  createWorkflowCheckpointer
} from '@future-agi/omega-core';
import { OmegaCrewMemory } from '../src/omega-crew/memory.js';
import {
  createNightwatchCrewTools,
  pollLiveSonar,
  HANDOFF_SCHEMA_VERSION
} from '../src/omega-crew/tools.js';
import { runOrResumeCycleWorkflow } from '../src/omega-crew/workflow.js';
import { reconcileShiftState, appendTelemetryIdempotent, verifyTelemetryChain, TELEMETRY_CHAIN_GENESIS } from '../src/omega-crew/state-authority.js';

async function spawnAndKillAtStage({ tmp, workflowStorePath, memoryPath, eventsLog, threadId, killOnScript }) {
  const marker = path.join(tmp, 'kill-marker-' + killOnScript);
  const childCode = [
    "import fs from 'node:fs';",
    "import { OmegaCrewMemory } from './src/omega-crew/memory.js';",
    "import { runOrResumeCycleWorkflow } from './src/omega-crew/workflow.js';",
    "const logEvent = (e) => fs.appendFileSync(process.env.NW_EVENTS, e + '\\n', 'utf8');",
    "await runOrResumeCycleWorkflow({",
    "  cycle: 1,",
    "  threadId: process.env.NW_THREAD,",
    "  targetRepo: process.env.NW_TMP,",
    "  runLiveRepair: true,",
    "  crewMemory: new OmegaCrewMemory(process.env.NW_MEM),",
    "  workflowStorePath: process.env.NW_WF,",
    "  adapters: {",
    "    pollLiveSonar: async () => { logEvent('sonar'); return { ok: true, gate: 'OK', openIssues: 0, durationMs: 2 }; },",
    "    inspectTargetRepo: (repoDir) => ({ ok: true, targetRepo: repoDir, dirtyFiles: 0, durationMs: 1 }),",
    "    runNodeScript: async (rel) => {",
    "      const tag = rel.includes('multifile') ? 'repair' : (rel.includes('night-crew') ? 'nightCrew' : 'tirion');",
    "      logEvent(tag);",
    "      if (tag === process.env.NW_KILL_TAG) {",
    "        fs.writeFileSync(process.env.NW_MARKER, 'entered', 'utf8');",
    "        await new Promise((r) => setTimeout(r, 15000));",
    "      }",
    "      return { ok: true, status: 0, durationMs: 2, summary: tag };",
    "    }",
    "  }",
    "});"
  ].join('\n');

  const child = spawn(process.execPath, ['--input-type=module', '-e', childCode], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NW_TMP: tmp,
      NW_WF: workflowStorePath,
      NW_MEM: memoryPath,
      NW_EVENTS: eventsLog,
      NW_MARKER: marker,
      NW_THREAD: threadId,
      NW_KILL_TAG: killOnScript
    },
    stdio: 'ignore'
  });

  const exitPromise = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  const deadline = Date.now() + 10000;
  while (!fs.existsSync(marker) && child.exitCode === null && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 40));
  }
  assert.equal(fs.existsSync(marker), true, 'Child should have entered stage ' + killOnScript);
  child.kill('SIGKILL');
  const exitInfo = await exitPromise;
  assert.equal(exitInfo.signal, 'SIGKILL');
}

test('Typed handoff survives mid-cycle resume with 0 closure coupling, seals store, and hydrates on replay', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-handoff-resume-'));
  try {
    const workflowStorePath = path.join(tmp, 'omega-workflow-runs.json');
    const memoryPath = path.join(tmp, 'omega-memory.json');
    const threadId = 'shift-test-cycle-1';
    const counts = { sonar: 0, repo: 0, repair: 0, nightCrew: 0, tirion: 0 };

    const makeAdapters = (failRepair) => ({
      pollLiveSonar: async () => {
        counts.sonar += 1;
        return { ok: true, gate: 'OK', openIssues: 0, durationMs: 5 };
      },
      inspectTargetRepo: (repoDir) => {
        counts.repo += 1;
        return { ok: true, targetRepo: repoDir, dirtyFiles: 0, durationMs: 2 };
      },
      runNodeScript: async (scriptRelPath) => {
        if (scriptRelPath.includes('multifile')) {
          counts.repair += 1;
          if (failRepair) throw new Error('INJECTED_TIRION_STEP3_CRASH');
          return { ok: true, status: 0, durationMs: 12, summary: 'repaired-2-files' };
        }
        if (scriptRelPath.includes('night-crew')) {
          counts.nightCrew += 1;
          return { ok: true, status: 0, durationMs: 8, summary: 'tiers-ok' };
        }
        counts.tirion += 1;
        return { ok: true, status: 0, durationMs: 6, summary: 'tirion-sealed' };
      }
    });

    const first = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId,
      targetRepo: tmp,
      runLiveRepair: true,
      crewMemory: new OmegaCrewMemory(memoryPath),
      workflowStorePath,
      adapters: makeAdapters(true)
    });
    assert.equal(first.status, 'failed');
    assert.equal(first.resumedMidCycle, false);
    assert.deepEqual(counts, { sonar: 1, repo: 1, repair: 1, nightCrew: 0, tirion: 0 });

    const resumed = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId,
      targetRepo: tmp,
      runLiveRepair: true,
      crewMemory: new OmegaCrewMemory(memoryPath),
      workflowStorePath,
      adapters: makeAdapters(false)
    });
    assert.equal(resumed.status, 'succeeded');
    assert.equal(resumed.resumedMidCycle, true);
    assert.equal(resumed.hydratedFromCompletedWorkflow, false);
    assert.deepEqual(counts, { sonar: 1, repo: 1, repair: 2, nightCrew: 1, tirion: 1 });
    assert.equal(resumed.handoff?.schemaVersion, HANDOFF_SCHEMA_VERSION);
    assert.equal(resumed.handoff?.ok, true);
    assert.equal(resumed.handoff?.sonarLive?.gate, 'OK');
    assert.equal(resumed.handoff?.memStats?.uniqueSignals, 2);

    const store = new FileWorkflowRunStore(workflowStorePath);
    const saved = await store.listByThread(threadId);
    assert.equal(saved[0]?.status, 'succeeded');
    assert.equal(saved[0]?.metadata?.resumedFromRunId, first.runId);

    const replayed = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId,
      targetRepo: tmp,
      runLiveRepair: true,
      crewMemory: new OmegaCrewMemory(memoryPath),
      workflowStorePath,
      adapters: makeAdapters(false)
    });
    assert.equal(replayed.status, 'succeeded');
    assert.equal(replayed.hydratedFromCompletedWorkflow, true);
    assert.equal(replayed.handoff?.ok, true);
    assert.deepEqual(counts, { sonar: 1, repo: 1, repair: 2, nightCrew: 1, tirion: 1 });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Agent tools fail closed with HANDOFF_CONTRACT_VIOLATION when upstream contract is missing', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-handoff-contract-'));
  try {
    const crewMemory = new OmegaCrewMemory(path.join(tmp, 'mem.json'));
    const { byName } = createNightwatchCrewTools({
      crewMemory,
      targetRepo: tmp,
      cycle: 1,
      runLiveRepair: false
    });

    await assert.rejects(
      () => byName.omegaMemoryTriage.execute({ cycle: 1, targetRepo: tmp }),
      /HANDOFF_CONTRACT_VIOLATION:omega_memory_triage:missing_sonarLive/
    );
    await assert.rejects(
      () => byName.ollieReporter.execute({
        schemaVersion: HANDOFF_SCHEMA_VERSION,
        cycle: 1,
        targetRepo: tmp,
        sonarLive: { ok: true, gate: 'OK', openIssues: 0 }
      }),
      /HANDOFF_CONTRACT_VIOLATION:ollie_reporter:missing_targetAudit/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Corrupt or tampered encrypted FileWorkflowRunStore fails closed with CORRUPT_WORKFLOW_STORE', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-corrupt-wf-'));
  try {
    const wfPath = path.join(tmp, 'omega-workflow-runs.json');
    fs.writeFileSync(wfPath, 'omega-encrypted-store v2 aes-256-gcm deadbeefdeadbeef workflow-runs\nTAMPERED_CIPHERTEXT!!!\n', 'utf8');

    await assert.rejects(
      () => runOrResumeCycleWorkflow({
        cycle: 1,
        threadId: 'shift-corrupt-cycle-1',
        targetRepo: tmp,
        runLiveRepair: false,
        crewMemory: new OmegaCrewMemory(path.join(tmp, 'mem.json')),
        workflowStorePath: wfPath
      }),
      /CORRUPT_WORKFLOW_STORE:/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('FileDurableRunStore overrides missing, corrupt, and split-brain checkpoint.json including Cycle-1 kills', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-authority-'));
  try {
    const durablePath = path.join(tmp, 'omega-durable-runs.json');
    const ckptPath = path.join(tmp, 'checkpoint.json');
    const telemetryPath = path.join(tmp, 'telemetry.jsonl');
    const durableStore = new FileDurableRunStore(durablePath);

    const first = await reconcileShiftState({
      durableStore,
      ckptFile: ckptPath,
      totalCycles: 4,
      targetRepo: tmp
    });
    assert.equal(first.mode, 'fresh');
    assert.deepEqual(first.state.completedCycles, []);

    fs.unlinkSync(ckptPath);
    const cycle1Resume = await reconcileShiftState({
      durableStore,
      ckptFile: ckptPath,
      totalCycles: 4,
      targetRepo: tmp
    });
    assert.equal(cycle1Resume.mode, 'resumed');
    assert.equal(cycle1Resume.state.omegaDurableRunId, first.state.omegaDurableRunId);
    assert.equal(cycle1Resume.state.shiftId, first.state.shiftId);
    assert.equal(cycle1Resume.splitBrainReconciled, true);

    await durableStore.checkpoint(first.state.omegaDurableRunId, { cycle: 1, ok: true, toolJournalEntries: 7 });
    await durableStore.checkpoint(first.state.omegaDurableRunId, { cycle: 2, ok: true, toolJournalEntries: 14 });
    fs.writeFileSync(ckptPath, JSON.stringify({
      shiftId: first.state.shiftId,
      omegaDurableRunId: first.state.omegaDurableRunId,
      totalCycles: 4,
      completedCycles: [1, 2, 3, 4],
      restarts: 1
    }), 'utf8');

    const splitBrain = await reconcileShiftState({
      durableStore,
      ckptFile: ckptPath,
      totalCycles: 4,
      targetRepo: tmp
    });
    assert.equal(splitBrain.mode, 'resumed');
    assert.equal(splitBrain.splitBrainReconciled, true);
    assert.deepEqual(splitBrain.state.completedCycles, [1, 2]);
    assert.equal(splitBrain.state.toolJournalEntries, 14);
    assert.equal(splitBrain.state.restarts, 2);

    fs.writeFileSync(ckptPath, '{"shiftId":"torn-write', 'utf8');
    const torn = await reconcileShiftState({
      durableStore,
      ckptFile: ckptPath,
      totalCycles: 4,
      targetRepo: tmp
    });
    assert.equal(torn.mode, 'resumed');
    assert.equal(torn.ckptCorrupt, true);
    assert.deepEqual(torn.state.completedCycles, [1, 2]);

    assert.equal(appendTelemetryIdempotent(telemetryPath, { cycle: 1, ok: true }), true);
    assert.equal(appendTelemetryIdempotent(telemetryPath, { cycle: 1, ok: true }), false);

    await durableStore.checkpoint(first.state.omegaDurableRunId, { cycle: 'SHIFT_COMPLETE', status: 'COMPLETED' });
    await durableStore.update(first.state.omegaDurableRunId, { status: 'completed' });
    await assert.rejects(
      () => reconcileShiftState({
        durableStore,
        ckptFile: ckptPath,
        totalCycles: 4,
        targetRepo: tmp,
        explicitResume: true
      }),
      /NO_INCOMPLETE_SHIFT_TO_RESUME:/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Omitting workflow tool journal emits process warning OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-journal-warn-'));
  const warnings = [];
  const onWarning = (w) => warnings.push({ code: w?.code, message: w?.message });
  process.on('warning', onWarning);
  try {
    const store = new FileWorkflowRunStore(path.join(tmp, 'wf.json'));
    const checkpointer = createWorkflowCheckpointer({ store, durability: 'sync' });
    const t = tool({
      name: 'probe_tool',
      description: 'probe',
      inputSchema: { type: 'object', additionalProperties: true },
      execute: async () => ({ ok: true })
    });
    const wf = defineWorkflow({ id: 'journal-check', name: 'journal-check', steps: [toolStep('s1', t)] });
    const appNoJournal = createOmega({ tools: [t] });
    const res = await appNoJournal.runWorkflow(wf, { cycle: 1 }, { threadId: 'no-journal-1', checkpointer });
    assert.equal(res.status, 'succeeded');
    await new Promise((r) => setImmediate(r));
    const sawJournalWarning = warnings.some((w) => w.code === 'OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT');
    assert.equal(sawJournalWarning, true, 'Expected process warning code OMEGA_WORKFLOW_TOOL_JOURNAL_ABSENT');
  } finally {
    process.off('warning', onWarning);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('SonarCloud API HTTP 429 rate-limit degrades honestly to OFFLINE and blocks green seal', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-sonar-429-'));
  try {
    const rateLimited = await pollLiveSonar({
      fetchFn: async () => ({ ok: false, status: 429 }),
      retryDelayMs: 0
    });
    assert.equal(rateLimited.ok, false);
    assert.equal(rateLimited.gate, 'OFFLINE');
    assert.equal(rateLimited.openIssues, -1);
    assert.match(String(rateLimited.error), /HTTP 429/);

    const wfRes = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId: 'shift-sonar-429-cycle-1',
      targetRepo: tmp,
      runLiveRepair: false,
      crewMemory: new OmegaCrewMemory(path.join(tmp, 'mem.json')),
      workflowStorePath: path.join(tmp, 'wf.json'),
      adapters: {
        pollLiveSonar: async () => rateLimited,
        inspectTargetRepo: (repoDir) => ({ ok: true, targetRepo: repoDir, dirtyFiles: 0, durationMs: 1 }),
        runNodeScript: async () => ({ ok: true, status: 0, durationMs: 2, summary: 'ok' })
      }
    });
    assert.equal(wfRes.status, 'succeeded');
    assert.equal(wfRes.handoff?.sonarLive?.gate, 'OFFLINE');
    assert.equal(wfRes.handoff?.ok, false, 'ollie_reporter must never seal ok=true when SonarCloud is OFFLINE');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('OS SIGKILL mid-Step-3 (side-effecting tirion_fixer) fails closed via Omega tool journal refusal with 0 repeated Steps 1-2', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-sigkill-refusal-'));
  try {
    const workflowStorePath = path.join(tmp, 'omega-workflow-runs.json');
    const memoryPath = path.join(tmp, 'omega-memory.json');
    const eventsLog = path.join(tmp, 'events.log');
    const threadId = 'shift-sigkill-refusal-1';

    await spawnAndKillAtStage({ tmp, workflowStorePath, memoryPath, eventsLog, threadId, killOnScript: 'repair' });

    const logEvent = (e) => fs.appendFileSync(eventsLog, e + '\n', 'utf8');
    const resumed = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId,
      targetRepo: tmp,
      runLiveRepair: true,
      crewMemory: new OmegaCrewMemory(memoryPath),
      workflowStorePath,
      adapters: {
        pollLiveSonar: async () => { logEvent('sonar'); return { ok: true, gate: 'OK', openIssues: 0, durationMs: 2 }; },
        inspectTargetRepo: (repoDir) => ({ ok: true, targetRepo: repoDir, dirtyFiles: 0, durationMs: 1 }),
        runNodeScript: async (rel) => {
          const tag = rel.includes('multifile') ? 'repair' : (rel.includes('night-crew') ? 'nightCrew' : 'tirion');
          logEvent(tag);
          return { ok: true, status: 0, durationMs: 2, summary: tag };
        }
      }
    });

    assert.equal(resumed.resumedMidCycle, true);
    assert.equal(resumed.status, 'failed');
    assert.equal(resumed.journalRefused, true);
    assert.equal(resumed.refusedNodeId, 'tirion-fixer');
    assert.match(String(resumed.refusalError), /external effect is indeterminate/);

    const events = fs.readFileSync(eventsLog, 'utf8').trim().split('\n');
    assert.deepEqual(events, ['sonar', 'repair'], 'Steps 1-2 must not repeat and side-effecting Step 3 must not double-execute');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('OS SIGKILL mid-Step-4 (read-only worktree_sonar_verifier) resumes seamlessly to succeeded with 0 repeated Steps 1-3', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-sigkill-recover-'));
  try {
    const workflowStorePath = path.join(tmp, 'omega-workflow-runs.json');
    const memoryPath = path.join(tmp, 'omega-memory.json');
    const eventsLog = path.join(tmp, 'events.log');
    const threadId = 'shift-sigkill-recover-1';

    await spawnAndKillAtStage({ tmp, workflowStorePath, memoryPath, eventsLog, threadId, killOnScript: 'nightCrew' });

    const logEvent = (e) => fs.appendFileSync(eventsLog, e + '\n', 'utf8');
    const resumed = await runOrResumeCycleWorkflow({
      cycle: 1,
      threadId,
      targetRepo: tmp,
      runLiveRepair: true,
      crewMemory: new OmegaCrewMemory(memoryPath),
      workflowStorePath,
      adapters: {
        pollLiveSonar: async () => { logEvent('sonar'); return { ok: true, gate: 'OK', openIssues: 0, durationMs: 2 }; },
        inspectTargetRepo: (repoDir) => ({ ok: true, targetRepo: repoDir, dirtyFiles: 0, durationMs: 1 }),
        runNodeScript: async (rel) => {
          const tag = rel.includes('multifile') ? 'repair' : (rel.includes('night-crew') ? 'nightCrew' : 'tirion');
          logEvent(tag);
          return { ok: true, status: 0, durationMs: 2, summary: tag };
        }
      }
    });

    assert.equal(resumed.resumedMidCycle, true);
    assert.equal(resumed.status, 'succeeded');
    assert.equal(resumed.journalRefused, false);
    assert.equal(resumed.handoff?.schemaVersion, HANDOFF_SCHEMA_VERSION);
    assert.equal(resumed.handoff?.ok, true);
    assert.equal(resumed.handoff?.memStats?.uniqueSignals, 2);

    const events = fs.readFileSync(eventsLog, 'utf8').trim().split('\n');
    assert.deepEqual(events, ['sonar', 'repair', 'nightCrew', 'nightCrew', 'tirion'], 'Steps 1-3 must not repeat; read-only Step 4 retries cleanly and Step 5 seals');

    const store = new FileWorkflowRunStore(workflowStorePath);
    const saved = await store.listByThread(threadId);
    assert.equal(saved[0]?.status, 'succeeded');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
test('Telemetry SHA-256 hash chain verifies authentic multi-cycle logs and fails closed on tampering', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-telemetry-chain-'));
  try {
    const telemetryPath = path.join(tmp, 'telemetry.jsonl');
    assert.equal(appendTelemetryIdempotent(telemetryPath, { cycle: 1, ok: true, sonarLive: { gate: 'OK', openIssues: 0 } }), true);
    assert.equal(appendTelemetryIdempotent(telemetryPath, { cycle: 2, ok: true, sonarLive: { gate: 'OK', openIssues: 0 } }), true);
    assert.equal(appendTelemetryIdempotent(telemetryPath, { cycle: 2, ok: true, sonarLive: { gate: 'OK', openIssues: 0 } }), false);

    const valid = verifyTelemetryChain(telemetryPath);
    assert.equal(valid.ok, true);
    assert.equal(valid.status, 'VERIFIED');
    assert.equal(valid.count, 2);
    assert.notEqual(valid.headHash, TELEMETRY_CHAIN_GENESIS);

    const lines = fs.readFileSync(telemetryPath, 'utf8').trim().split('\n');
    const rec2 = JSON.parse(lines[1]);
    rec2.sonarLive.openIssues = 99;
    lines[1] = JSON.stringify(rec2);
    fs.writeFileSync(telemetryPath, lines.join('\n') + '\n', 'utf8');

    const tampered = verifyTelemetryChain(telemetryPath);
    assert.equal(tampered.ok, false);
    assert.equal(tampered.status, 'TAMPERED');
    assert.equal(tampered.brokenAt, 2);
    assert.equal(tampered.reason, 'HASH_MISMATCH');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
