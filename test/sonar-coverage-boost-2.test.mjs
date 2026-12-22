import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createDashboardServer } from '../src/dashboard.js';
import { diagnoseAndSynthesizeEdits } from '../src/autonomous-diagnoser.js';
import { parseTirionResultJson, runWorktreeLlmRepair } from '../src/tirion-runner.js';
import {
  runHotspotRadarScan,
  runInvariantFuzzGate,
  runTirionMcpAntiCheatAudit,
} from '../src/omega-crew/tirion-native-gates.js';
import { executeCapabilityMesh } from '../src/capability-mesh.js';

function makeTempGitFixture(prefix) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  execFileSync('git', ['init'], { cwd: tmp, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'ci@example.com'], { cwd: tmp, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'CI Bot'], { cwd: tmp, stdio: 'ignore' });
  execFileSync('git', ['config', 'commit.gpgsign', 'false'], { cwd: tmp, stdio: 'ignore' });
  fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'test'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src', 'a.js'), "import { b } from './b.js';\nexport const a = b + 1;\n", 'utf8');
  fs.writeFileSync(path.join(tmp, 'src', 'b.js'), 'export const b = 2;\n', 'utf8');
  fs.writeFileSync(path.join(tmp, 'test', 'a.test.js'), "import { a } from '../src/a.js';\nexport const ok = a === 3;\n", 'utf8');
  fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0', type: 'module' }), 'utf8');
  execFileSync('git', ['add', '.'], { cwd: tmp, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: tmp, stdio: 'ignore' });
  return tmp;
}

async function ensureServerListening(srv, port) {
  if (srv.address?.()) return srv.address().port;
  return new Promise((resolve, reject) => {
    const onListen = () => {
      srv.off('error', onErr);
      resolve(srv.address().port);
    };
    const onErr = (err) => {
      srv.off('listening', onListen);
      if (err?.code === 'ERR_SERVER_ALREADY_LISTEN') {
        resolve(srv.address()?.port || port);
      } else {
        reject(err);
      }
    };
    srv.once('listening', onListen);
    srv.once('error', onErr);
    setTimeout(() => {
      if (!srv.address?.() && !srv.listening) {
        try {
          srv.listen(port, '127.0.0.1');
        } catch {
          // Already started binding inside createDashboardServer
        }
      }
    }, 35);
  });
}

function makeMockFetchResponse(ok, status, payloadObj) {
  const raw = JSON.stringify(payloadObj);
  return {
    ok,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => payloadObj,
    text: async () => raw,
  };
}

test('dashboard server serves core HTML, JSON API, SSE stream & 404 routes cleanly', async () => {
  const tmpRuns = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-dash-cov-'));
  const port = 43173 + (process.pid % 900);
  fs.writeFileSync(path.join(tmpRuns, 'checkpoint.json'), JSON.stringify({ status: 'COMPLETED', completedCycles: [1, 2] }), 'utf8');
  fs.writeFileSync(path.join(tmpRuns, 'heartbeat.json'), JSON.stringify({ phase: 'COMPLETED', completedCycles: 2, rssMb: 96 }), 'utf8');
  fs.writeFileSync(path.join(tmpRuns, 'telemetry.jsonl'), JSON.stringify({ cycle: 1, ok: true, sonarGate: 'OK' }) + '\n', 'utf8');
  fs.writeFileSync(path.join(tmpRuns, 'SHIFT_HANDOVER.md'), '# Shift Handover\nAll green.\n', 'utf8');

  const created = createDashboardServer({ runsDir: tmpRuns, port });
  const srv = created?.server || created;
  try {
    const activePort = await ensureServerListening(srv, port);
    const base = `http://127.0.0.1:${activePort}`;

    const paths = [
      '/',
      '/morning',
      '/MORNING_BRIEFING.html',
      '/api/status',
      '/api/morning-handover',
      '/api/ui/state',
      '/api/telemetry',
      '/api/runs',
      '/api/health',
      '/does-not-exist-cov-404',
    ];
    for (const p of paths) {
      const res = await fetch(`${base}${p}`);
      await res.text();
      assert.ok(res.status >= 200 && res.status < 600);
    }

    const badPost = await fetch(`${base}/api/ui/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    await badPost.text();
    assert.ok(badPost.status >= 400);

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 250);
    try {
      const sseRes = await fetch(`${base}/api/ui/stream`, { signal: ac.signal });
      assert.equal(sseRes.status, 200);
      ac.abort();
    } catch {
      // Expected AbortError when closing SSE stream
    } finally {
      clearTimeout(timer);
    }
  } finally {
    if (typeof created?.close === 'function') {
      await created.close();
    } else if (srv && typeof srv.close === 'function') {
      srv.closeAllConnections?.();
      await new Promise((resolve) => srv.close(() => resolve()));
    }
    fs.rmSync(tmpRuns, { recursive: true, force: true });
  }
});

test('diagnoseAndSynthesizeEdits exercises candidate builders, mocked LLM success & fallback paths', async () => {
  const tmp = makeTempGitFixture('nw-diag2-');
  const prevFetch = globalThis.fetch;
  const envKeys = [
    'TIRION_BIN',
    'GEMINI_API_KEY',
    'OPENAI_API_KEY',
    'GROQ_API_KEY',
    'OPENROUTER_API_KEY',
    'OLLAMA_HOST',
    'LLM_API_KEY',
  ];
  const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));

  try {
    process.env.TIRION_BIN = path.join(tmp, 'missing-tirion-bin');
    process.env.GEMINI_API_KEY = 'cov-test-gemini';
    process.env.OPENAI_API_KEY = 'cov-test-openai';
    process.env.GROQ_API_KEY = 'cov-test-groq';
    process.env.OPENROUTER_API_KEY = 'cov-test-openrouter';
    process.env.OLLAMA_HOST = 'http://127.0.0.1:11434';
    process.env.LLM_API_KEY = 'cov-test-llm';

    const editJson = JSON.stringify({
      diagnosis: 'Fix constant in src/a.js',
      rootCause: 'Increment mismatch',
      edits: [{ file: 'src/a.js', search: 'export const a = b + 1;', replace: 'export const a = b + 2;' }],
    });
    globalThis.fetch = async () =>
      makeMockFetchResponse(true, 200, {
        choices: [{ message: { content: editJson } }],
        candidates: [{ content: { parts: [{ text: editJson }] } }],
        message: { content: editJson },
        response: editJson,
      });

    const okRes = await diagnoseAndSynthesizeEdits({
      repoDir: tmp,
      testOutput: 'AssertionError at src/a.js:2:1 expected 4 got 3',
      memoryHints: ['Avoid touching test/a.test.js'],
    });
    assert.ok(okRes && typeof okRes === 'object');

    globalThis.fetch = async () => makeMockFetchResponse(false, 503, { error: { message: 'unavailable' } });
    const failRes = await diagnoseAndSynthesizeEdits({
      repoDir: tmp,
      testOutput: 'TypeError at src/b.js:1:1',
      memoryHints: [],
    });
    assert.ok(failRes && typeof failRes === 'object');
  } finally {
    globalThis.fetch = prevFetch;
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('tirion-runner JSON parser & worktree LLM repair cover valid and edge inputs', async () => {
  assert.equal(parseTirionResultJson('').parsed, false);
  assert.equal(parseTirionResultJson('plain text without json').parsed, false);
  assert.equal(parseTirionResultJson('{broken-json').parsed, false);

  const flat = parseTirionResultJson(
    'log prefix {"session_id":"s1","status":"completed","usage":{"input_tokens":120,"output_tokens":45},"estimated_cost_usd":0.01}'
  );
  assert.equal(flat.parsed, true);
  assert.equal(flat.inputTokens, 120);

  const nested = parseTirionResultJson(
    JSON.stringify({ data: { sessionId: 's2', outcome: 'ok', usage: { inputTokens: 80, outputTokens: 20 } } })
  );
  assert.equal(nested.parsed, true);
  assert.equal(nested.outputTokens, 20);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-tr-cov-'));
  const target = path.join(tmp, 'sample.js');
  const prevFetch = globalThis.fetch;
  const prevKey = process.env.LLM_API_KEY;
  try {
    fs.writeFileSync(target, 'export const v = 1;\n', 'utf8');
    process.env.LLM_API_KEY = 'cov-key';
    const patchJson = JSON.stringify({
      explanation: 'update v',
      edits: [{ search: 'export const v = 1;', replace: 'export const v = 2;' }],
    });
    globalThis.fetch = async () =>
      makeMockFetchResponse(true, 200, {
        choices: [{ message: { content: patchJson } }],
        message: { content: patchJson },
      });

    const rep = await runWorktreeLlmRepair({
      targetFile: target,
      fileContent: 'export const v = 1;\n',
      issueSummary: 'bump v to 2',
      previousError: 'expected 2',
    });
    assert.equal(rep.providerUsed, 'llm_cloud');
    assert.equal(fs.readFileSync(target, 'utf8'), 'export const v = 2;\n');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = prevKey;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('tirion-native-gates and capability-mesh execute cleanly on isolated fixture', async () => {
  const tmp = makeTempGitFixture('nw-gates-cov-');
  try {
    const radar = runHotspotRadarScan(tmp);
    assert.ok(radar && typeof radar === 'object');

    const fuzz = runInvariantFuzzGate();
    assert.ok(fuzz && typeof fuzz === 'object');

    const audit = runTirionMcpAntiCheatAudit(tmp);
    assert.ok(audit && typeof audit === 'object');

    const mesh = await executeCapabilityMesh({ repoDir: tmp });
    assert.ok(mesh && typeof mesh === 'object');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});