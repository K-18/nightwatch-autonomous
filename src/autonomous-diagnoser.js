import { loadLocalEnv } from './env-loader.js';
loadLocalEnv();
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const TIRION_ENV_EXACT = new Set([
  'PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'COMSPEC', 'ComSpec',
  'WINDIR', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA',
  'APPDATA', 'HOME', 'PATHEXT', 'PROGRAMFILES', 'ProgramFiles',
  'PROGRAMDATA', 'ProgramData', 'OS', 'COMPUTERNAME', 'USERNAME',
  'HOMEDRIVE', 'HOMEPATH', 'NUMBER_OF_PROCESSORS', 'NODE_ENV',
  'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS', 'TIRION_HOME'
]);
const TIRION_ENV_PREFIXES = [
  'GEMINI_', 'GOOGLE_', 'OPENAI_', 'OPENROUTER_', 'GROQ_',
  'ANTHROPIC_', 'OLLAMA_', 'SONAR_', 'GITHUB_', 'NIGHTWATCH_', 'TIRION_CONFIG_'
];

function isAllowedTirionEnvKey(key) {
  if (TIRION_ENV_EXACT.has(key)) return true;
  if (key === 'TIRION_BUILD_PROVIDER_PROFILE' || key === 'TIRION_BUILD_BASE_MODEL') return false;
  return TIRION_ENV_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function sanitizeTirionChildEnv(baseEnv = process.env) {
  const clean = {};
  for (const [k, v] of Object.entries(baseEnv)) {
    if (v === undefined) continue;
    if (!isAllowedTirionEnvKey(k)) continue;
    const strVal = String(v);
    if (strVal.length > 8192) continue;
    clean[k] = strVal;
  }
  return clean;
}


const MAX_CONTEXT_FILES = 8;
const MAX_CONTEXT_CHARS = 24000;

function listJsFiles(repoDir, folder) {
  const dir = path.join(repoDir, folder);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.js') || f.endsWith('.mjs'))
    .sort((a, b) => a.localeCompare(b))
    .map((f) => `${folder}/${f}`);
}

function extractSeedFilesFromStack(repoDir, testOutput) {
  const seeds = new Set();
  const normalized = String(testOutput || '').replaceAll('\\', '/');
  const matches = normalized.matchAll(/(?:src|test)\/[a-zA-Z0-9._/-]+\.(?:js|mjs)/g);
  for (const m of matches) {
    const rel = m[0];
    if (fs.existsSync(path.join(repoDir, rel))) seeds.add(rel);
  }
  return [...seeds].sort((a, b) => a.localeCompare(b));
}

function extractLocalImports(repoDir, relFile, content) {
  const deps = [];
  const dir = path.dirname(relFile);
  const regex = /(?:from\s+|import\s+|require\(\s*)['"](\.[^'"]+)['"]/g;
  for (const m of content.matchAll(regex)) {
    const raw = m[1];
    const resolved = path.posix.normalize(path.posix.join(dir, raw));
    const candidates = [resolved, `${resolved}.js`, `${resolved}.mjs`];
    const hit = candidates.find((c) => fs.existsSync(path.join(repoDir, c)));
    if (hit) deps.push(hit);
  }
  return deps.sort((a, b) => a.localeCompare(b));
}

/**
 * Targeted Retrieval:
 * 1. Parses stack trace / failing test output for seed files.
 * 2. Traverses their local import graph (BFS) so only relevant modules are loaded.
 * 3. Enforces strict file & character budgets so 50+ file repos never overflow LLM limits.
 */
export function retrieveRelevantFiles(repoDir, testOutput = '') {
  const seeds = extractSeedFilesFromStack(repoDir, testOutput);
  const queue = seeds.length > 0
    ? [...seeds]
    : [...listJsFiles(repoDir, 'test').slice(0, 2), ...listJsFiles(repoDir, 'src').slice(0, 4)];

  const visited = new Set();
  const collected = [];
  let totalChars = 0;

  while (queue.length > 0 && collected.length < MAX_CONTEXT_FILES) {
    const relPath = queue.shift();
    if (!relPath || visited.has(relPath)) continue;
    visited.add(relPath);

    const abs = path.join(repoDir, relPath);
    if (!fs.existsSync(abs)) continue;
    const content = fs.readFileSync(abs, 'utf8');
    if (totalChars + content.length > MAX_CONTEXT_CHARS && collected.length > 0) continue;

    collected.push({ relPath, content });
    totalChars += content.length;

    for (const dep of extractLocalImports(repoDir, relPath, content)) {
      if (!visited.has(dep)) queue.push(dep);
    }
  }

  return {
    strategy: seeds.length > 0 ? 'stack-trace-import-graph' : 'bounded-fallback-scan',
    seedFiles: seeds,
    totalChars,
    files: collected
  };
}

function buildRepairPrompt(files, testOutput, memoryHints = []) {
  const fileBlocks = files
    .map((f) => `### FILE: ${f.relPath}\n\`\`\`js\n${f.content}\n\`\`\``)
    .join('\n\n');

  const memorySection = memoryHints.length > 0
    ? [
        '### PAST EPISODIC MEMORY HINTS (FROM OMEGA BM25)',
        ...memoryHints.map((h, i) => `${i + 1}. [${h.rule || 'past-fix'}] ${h.summary}`),
        ''
      ].join('\n')
    : '';

  return [
    'You are Tirion, an autonomous code repair engineer running inside Future AGI Omega.',
    'Analyze the failing test output, test assertions, and targeted import-graph source files below.',
    'Fix ALL bugs in src/ files (never edit test/ files) so every test assertion passes.',
    'Return ONLY valid JSON with this exact schema (no markdown fences, no prose):',
    '{"findings":[{"file":"src/...","rule":"...","diagnosis":"..."}],"edits":[{"file":"src/...","find":"exact substring from file","replace":"exact replacement substring"}]}',
    '',
    memorySection,
    '### FAILING TEST OUTPUT',
    String(testOutput || '').slice(0, 4000),
    '',
    '### TARGETED REPOSITORY FILES',
    fileBlocks
  ].join('\n');
}

function extractJsonObject(rawText) {
  let cleaned = String(rawText || '').trim();
  if (cleaned.startsWith('```')) {
    const nl = cleaned.indexOf('\n');
    cleaned = nl === -1 ? cleaned.slice(3) : cleaned.slice(nl + 1);
  }
  if (cleaned.endsWith('```')) {
    cleaned = cleaned.slice(0, -3).trim();
  }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('LLM response did not contain a JSON object');
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function callGemini(prompt, apiKey) {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const isVertexExpress = String(apiKey).startsWith('AQ.');
  const url = isVertexExpress
    ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
    })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return { provider: 'gemini', model, parsed: extractJsonObject(data?.candidates?.[0]?.content?.parts?.[0]?.text || '') };
}

async function callOpenAICompatible({ provider, endpoint, model, apiKey, prompt, extraHeaders = {}, useJsonMode = true }) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.1,
      ...(useJsonMode ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: 'You are Tirion, an autonomous code repair engine. Return only strict JSON.' },
        { role: 'user', content: prompt }
      ]
    })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return { provider, model, parsed: extractJsonObject(data?.choices?.[0]?.message?.content || '') };
}

async function callAnthropic(prompt, apiKey) {
  const model = process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      temperature: 0.1,
      messages: [{ role: 'user', content: prompt }]
    })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return { provider: 'anthropic', model, parsed: extractJsonObject(data?.content?.[0]?.text || '') };
}

function runOfflineFallback(files) {
  const edits = [];
  const findings = [];
  for (const file of files) {
    if (!file.relPath.startsWith('src/')) continue;
    const sortMatch = file.content.match(/return ([^\n;]+)\.sort\(\);/);
    if (sortMatch) {
      edits.push({
        file: file.relPath,
        find: sortMatch[0],
        replace: `return ${sortMatch[1]}.sort((a, b) => a - b);`
      });
      findings.push({ file: file.relPath, rule: 'javascript:S2871', diagnosis: 'Bare .sort() sorts numbers lexicographically' });
    }
    const taxMatch = file.content.match(/const\s+tax\s*=\s*Number\(\(subtotal\s*\*\s*\(1\s*\+\s*([a-zA-Z0-9_]+)\)\)\.toFixed\(2\)\);/);
    if (taxMatch && /subtotal\s*\+\s*tax/.test(file.content)) {
      edits.push({
        file: file.relPath,
        find: taxMatch[0],
        replace: `const tax = Number((subtotal * ${taxMatch[1]}).toFixed(2));`
      });
      findings.push({ file: file.relPath, rule: 'logic:double-counted-principal', diagnosis: 'Tax formula multiplies by (1 + rate) before adding subtotal again' });
    }
  }
  return { findings, edits };
}

function tryParseJsonSlice(s, start, end) {
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

function skipJsonString(s, quoteIdx) {
  let i = quoteIdx + 1;
  while (i < s.length) {
    if (s[i] === '\\') { i += 2; continue; }
    if (s[i] === '"') return i;
    i++;
  }
  return s.length;
}

function findJsonEndIndex(s, start) {
  let depth = 0;
  let i = start;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"') {
      i = skipJsonString(s, i) + 1;
      continue;
    }
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (depth === 0) return i;
    i++;
  }
  return -1;
}

function extractFirstJsonObject(text) {
  const s = String(text || '');
  let idx = s.indexOf('{');
  while (idx !== -1) {
    const end = findJsonEndIndex(s, idx);
    if (end === -1) return null;
    const parsed = tryParseJsonSlice(s, idx, end);
    if (parsed) return parsed;
    idx = s.indexOf('{', idx + 1);
  }
  return null;
}

function recordDiagnoserTelemetry(result) {
  try {
    const dir = path.join(process.cwd(), '.nightwatch');
    fs.mkdirSync(dir, { recursive: true });
    const record = {
      capturedAt: new Date().toISOString(),
      mode: result.mode,
      usedLiveLLM: Boolean(result.usedLiveLLM),
      provider: result.provider,
      model: result.model,
      durationMs: result.durationMs ?? 0,
      editsCount: Array.isArray(result.edits) ? result.edits.length : 0,
      failoverAttempts: result.failoverAttempts || []
    };
    fs.writeFileSync(path.join(dir, 'last-diagnoser-telemetry.json'), JSON.stringify(record, null, 2) + '\n', 'utf8');
  } catch {
    // Non-fatal telemetry write
  }
}

const TIRION_PATCH_SCHEMA = JSON.stringify({
  type: 'object',
  required: ['edits'],
  properties: {
    diagnosis: { type: 'string' },
    edits: {
      type: 'array',
      items: {
        type: 'object',
        required: ['file', 'search', 'replace'],
        properties: {
          file: { type: 'string' },
          search: { type: 'string' },
          replace: { type: 'string' }
        }
      }
    }
  }
});

function runTirionWithProfile({ tirionBin, repoDir, prompt, providerProfile, model, timeoutMs }) {
  const args = [
    '--ephemeral',
    '--quiet',
    '--no-subagents',
    '--no-memory-auto-save',
    '--deny-tool', '*',
    '--output-schema', TIRION_PATCH_SCHEMA,
    '--output-schema-retries', '2',
    '--timeout', String(Math.max(30, Math.floor(timeoutMs / 1000))),
    '--build-provider-profile', providerProfile,
    '--build-base-model', model,
    '--prompt', prompt
  ];
  const childEnv = sanitizeTirionChildEnv(process.env);
  const t0 = Date.now();
  const res = spawnSync(tirionBin, args, { cwd: repoDir, env: childEnv, encoding: 'utf8', timeout: timeoutMs });
  const elapsed = Date.now() - t0;
  const parsed = extractFirstJsonObject(res.stdout);
  if (res.status !== 0 || !parsed) {
    const errLines = String(res.stderr || res.error?.message || '').trim().split(/\r?\n/).filter(Boolean);
    const errHint = errLines.slice(-2).join(' | ') || 'no valid JSON output';
    throw new Error('tirion-cli[' + providerProfile + '/' + model + '] failed (status=' + res.status + ', durationMs=' + elapsed + '): ' + errHint.slice(0, 140));
  }
  return {
    provider: 'tirion-cli',
    model: providerProfile + '/' + model,
    durationMs: elapsed,
    parsed
  };
}

function buildTirionCandidates({ tirionBin, repoDir, prompt }) {
  if (!fs.existsSync(tirionBin) || process.env.NIGHTWATCH_SKIP_TIRION === '1') {
    return [];
  }
  const cloudTimeoutMs = Number(process.env.TIRION_CLOUD_TIMEOUT_MS || 90000);
  const ollamaTimeoutMs = Number(process.env.TIRION_OLLAMA_TIMEOUT_MS || 240000);
  const tiers = [
    {
      providerProfile: process.env.NIGHTWATCH_TIRION_PROVIDER || 'google-2',
      model: process.env.NIGHTWATCH_TIRION_MODEL || 'gemini-3.5-flash-lite',
      timeoutMs: cloudTimeoutMs
    },
    {
      providerProfile: process.env.NIGHTWATCH_TIRION_BACKUP_PROVIDER || 'google',
      model: process.env.NIGHTWATCH_TIRION_BACKUP_MODEL || 'gemini-3.5-flash',
      timeoutMs: cloudTimeoutMs
    },
    {
      providerProfile: 'ollama',
      model: process.env.NIGHTWATCH_TIRION_OLLAMA_MODEL || 'qwen2.5-coder:7b',
      timeoutMs: ollamaTimeoutMs
    }
  ];
  return tiers.map((tier) => async () => runTirionWithProfile({ tirionBin, repoDir, prompt, ...tier }));
}

export async function diagnoseAndSynthesizeEdits({ repoDir, testOutput = '', memoryHints = [] } = {}) {
  const retrieval = retrieveRelevantFiles(repoDir, testOutput);
  const prompt = buildRepairPrompt(retrieval.files, testOutput, memoryHints);

  const candidates = [];
  const defaultTirionBin = process.platform === 'win32'
    ? path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'tirion', 'tirion.exe')
    : '/usr/local/bin/tirion';
  const tirionBin = process.env.TIRION_BIN || defaultTirionBin;
      const tirionCandidates = buildTirionCandidates({ tirionBin, repoDir, prompt });
  candidates.push(...tirionCandidates);
  const geminiKeys = [
    ...(process.env.GEMINI_API_KEYS ? process.env.GEMINI_API_KEYS.split(',') : []),
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_API_KEY_2,
    process.env.GEMINI_API_KEY_3,
    process.env.GOOGLE_API_KEY
  ].map((k) => String(k || '').trim()).filter(Boolean);

  for (const [idx, key] of [...new Set(geminiKeys)].entries()) {
    candidates.push(async () => {
      const res = await callGemini(prompt, key);
      return { ...res, provider: `gemini-acct-${idx + 1}` };
    });
  }
  if (process.env.GROQ_API_KEY) {
    candidates.push(() => callOpenAICompatible({
      provider: 'groq-llama',
      endpoint: 'https://api.groq.com/openai/v1/chat/completions',
      model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
      apiKey: process.env.GROQ_API_KEY,
      prompt
    }));
  }
  if (process.env.OPENROUTER_API_KEY) {
    candidates.push(() => callOpenAICompatible({
      provider: 'openrouter-llama',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      model: process.env.OPENROUTER_MODEL || 'openrouter/free',
      apiKey: process.env.OPENROUTER_API_KEY,
      prompt,
      useJsonMode: false,
      extraHeaders: { 'HTTP-Referer': 'https://github.com/K-18/nightwatch-autonomous', 'X-Title': 'Nightwatch Autonomous' }
    }));
  }
  if (process.env.OPENAI_API_KEY) {
    candidates.push(() => callOpenAICompatible({
      provider: 'openai',
      endpoint: 'https://api.openai.com/v1/chat/completions',
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      apiKey: process.env.OPENAI_API_KEY,
      prompt
    }));
  }
  if (process.env.ANTHROPIC_API_KEY) {
    candidates.push(() => callAnthropic(prompt, process.env.ANTHROPIC_API_KEY));
  }
  if (process.env.OLLAMA_HOST) {
    candidates.push(() => callOpenAICompatible({
      provider: 'ollama-llama',
      endpoint: `${process.env.OLLAMA_HOST.replace(/\/$/, '')}/v1/chat/completions`,
      model: process.env.OLLAMA_MODEL || 'llama3.2',
      apiKey: '',
      prompt
    }));
  }

  const activeCandidates = process.env.NIGHTWATCH_TIRION_ONLY === '1' ? candidates.slice(0, tirionCandidates.length) : candidates;
  const failoverAttempts = [];
  const diagStart = Date.now();
  for (const tryProvider of activeCandidates) {
    try {
      const res = await tryProvider();
      if (Array.isArray(res.parsed?.edits) && res.parsed.edits.length > 0) {
        const liveResult = {
          durationMs: res.durationMs ?? (Date.now() - diagStart),
          mode: `live-llm:${res.provider}`,
          usedLiveLLM: true,
          provider: res.provider,
          model: res.model,
          retrieval: { strategy: retrieval.strategy, fileCount: retrieval.files.length, totalChars: retrieval.totalChars },
          failoverAttempts,
          analyzedFiles: retrieval.files.map((f) => f.relPath),
          testFailureDetected: Boolean(testOutput),
          findings: Array.isArray(res.parsed.findings) ? res.parsed.findings : [],
          edits: res.parsed.edits
        };
        recordDiagnoserTelemetry(liveResult);
        return liveResult;
      }
      failoverAttempts.push({ provider: res.provider, status: 'EMPTY_EDITS' });
    } catch (err) {
      failoverAttempts.push({ error: err.message });
    }
  }

  const fallback = runOfflineFallback(retrieval.files);
  const fallbackResult = {
    durationMs: Date.now() - diagStart,
    mode: 'offline-deterministic-fallback',
    usedLiveLLM: false,
    provider: 'none',
    model: 'none',
    retrieval: { strategy: retrieval.strategy, fileCount: retrieval.files.length, totalChars: retrieval.totalChars },
    failoverAttempts,
    analyzedFiles: retrieval.files.map((f) => f.relPath),
    testFailureDetected: Boolean(testOutput),
    findings: fallback.findings,
    edits: fallback.edits
  };
  recordDiagnoserTelemetry(fallbackResult);
  return fallbackResult;
}
