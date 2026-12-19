import { loadLocalEnv } from './env-loader.js';
loadLocalEnv();
import fs from 'node:fs';
import path from 'node:path';

function collectDirFiles(repoDir, folder) {
  const dir = path.join(repoDir, folder);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.js') || f.endsWith('.mjs'))
    .sort((a, b) => a.localeCompare(b))
    .map((f) => ({
      relPath: `${folder}/${f}`,
      content: fs.readFileSync(path.join(dir, f), 'utf8')
    }));
}

function collectSourceFiles(repoDir) {
  return [...collectDirFiles(repoDir, 'src'), ...collectDirFiles(repoDir, 'test')];
}

function buildRepairPrompt(files, testOutput) {
  const fileBlocks = files
    .map((f) => `### FILE: ${f.relPath}\n\`\`\`js\n${f.content}\n\`\`\``)
    .join('\n\n');

  return [
    'You are Tirion, an autonomous code repair engineer running inside Future AGI Omega.',
    'Analyze the failing test output, test assertions, and source files below. Fix ALL bugs in src/ files (never edit test/ files) so every test assertion passes.',
    'Return ONLY valid JSON with this exact schema (no markdown fences, no prose):',
    '{"findings":[{"file":"src/...","rule":"...","diagnosis":"..."}],"edits":[{"file":"src/...","find":"exact substring from file","replace":"exact replacement substring"}]}',
    '',
    '### FAILING TEST OUTPUT',
    testOutput.slice(0, 4000),
    '',
    '### REPOSITORY SOURCE FILES',
    fileBlocks
  ].join('\n');
}

function extractJsonObject(rawText) {
  const cleaned = String(rawText || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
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
    const sortMatch = file.content.match(/return\s+([^\n;]+)\.sort\(\s*\)\s*;/);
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

/**
 * Multi-LLM Failover Diagnoser:
 * Automatically hops across configured free/paid LLM providers (Gemini -> Groq/Llama ->
 * OpenRouter/Llama -> OpenAI -> Anthropic -> Local Ollama) on rate limits or errors.
 */
export async function diagnoseAndSynthesizeEdits({ repoDir, testOutput = '' } = {}) {
  const files = collectSourceFiles(repoDir);
  const prompt = buildRepairPrompt(files, testOutput);

  const candidates = [];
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
      useJsonMode: false,
      apiKey: process.env.OPENROUTER_API_KEY,
      prompt,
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

  const failoverAttempts = [];
  for (const tryProvider of candidates) {
    try {
      const res = await tryProvider();
      if (Array.isArray(res.parsed?.edits) && res.parsed.edits.length > 0) {
        return {
          mode: `live-llm:${res.provider}`,
          usedLiveLLM: true,
          provider: res.provider,
          model: res.model,
          failoverAttempts,
          analyzedFiles: files.map((f) => f.relPath),
          testFailureDetected: Boolean(testOutput),
          findings: Array.isArray(res.parsed.findings) ? res.parsed.findings : [],
          edits: res.parsed.edits
        };
      }
      failoverAttempts.push({ provider: res.provider, status: 'EMPTY_EDITS' });
    } catch (err) {
      failoverAttempts.push({ error: err.message });
    }
  }

  const fallback = runOfflineFallback(files);
  return {
    mode: 'offline-deterministic-fallback',
    usedLiveLLM: false,
    provider: 'none',
    model: 'none',
    failoverAttempts,
    analyzedFiles: files.map((f) => f.relPath),
    testFailureDetected: Boolean(testOutput),
    findings: fallback.findings,
    edits: fallback.edits
  };
}