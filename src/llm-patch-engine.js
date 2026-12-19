function matchTrimmedLines(normContent, normSearch, normReplace) {
  const cLines = normContent.split('\n');
  const sLines = normSearch.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  if (sLines.length === 0) return null;
  for (let i = 0; i <= cLines.length - sLines.length; i++) {
    let allMatch = true;
    for (let j = 0; j < sLines.length; j++) {
      if (cLines[i + j].trim() !== sLines[j]) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      const updatedLines = [...cLines.slice(0, i), ...normReplace.split('\n'), ...cLines.slice(i + sLines.length)];
      return updatedLines.join('\n');
    }
  }
  return null;
}

function applyAnchorReplacement(content, search, replace) {
  if (search && content.includes(search)) {
    return { matched: true, updated: content.replace(search, replace) };
  }
  const usesCrlf = content.includes('\r\n');
  const normContent = content.replace(/\r\n/g, '\n');
  const normSearch = String(search || '').replace(/\r\n/g, '\n');
  const normReplace = String(replace || '').replace(/\r\n/g, '\n');
  if (normSearch && normContent.includes(normSearch)) {
    const replaced = normContent.replace(normSearch, normReplace);
    return { matched: true, updated: usesCrlf ? replaced.replace(/\n/g, '\r\n') : replaced };
  }
  const trimmedHit = matchTrimmedLines(normContent, normSearch, normReplace);
  if (trimmedHit !== null) {
    return { matched: true, updated: usesCrlf ? trimmedHit.replace(/\n/g, '\r\n') : trimmedHit };
  }
  return { matched: false, updated: content };
}

import fs from 'node:fs';
import path from 'node:path';

/**
 * Atomic file write (write temp -> rename) so SIGKILL never corrupts state.
 */
export function writeFileAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, filePath);
}

/**
 * Extracts a JSON object from an LLM response (handles raw JSON or fenced blocks).
 */
export function parseStructuredPatch(rawText) {
  const text = String(rawText || '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('llm_response_missing_json_object');
  }
  const parsed = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(parsed.edits) || parsed.edits.length === 0) {
    throw new Error('llm_response_missing_edits_array');
  }
  return parsed;
}

/**
 * Applies structured search/replace edits deterministically to a file inside a worktree.
 */
export function applyStructuredEdits(filePath, edits) {
  let content = fs.readFileSync(filePath, 'utf8');
  let appliedCount = 0;

  for (const edit of edits) {
    const search = String(edit?.search ?? '');
    const replace = String(edit?.replace ?? '');
    if (!search || !content.includes(search)) {
      throw new Error(`edit_search_block_not_found: ${search.slice(0, 60)}`);
    }
    content = content.replace(search, replace);
    appliedCount += 1;
  }

  writeFileAtomic(filePath, content);
  return { appliedCount };
}

/**
 * Tiered LLM caller:
 *   1) Cloud OpenAI-compatible API (LLM_API_KEY + LLM_BASE_URL + LLM_MODEL)
 *   2) Local Ollama GPU-pinned (num_ctx=4096, keep_alive=10m)
 */
export async function generateStructuredPatch({
  targetFile,
  fileContent,
  issueSummary,
  previousError = '',
  fetchImpl = globalThis.fetch,
} = {}) {
  const systemPrompt =
    'You are Nightwatch Autonomous, a senior software engineer. ' +
    'Return ONLY a valid JSON object with keys "explanation" (string) and "edits" (array of { "search": exact_existing_snippet, "replace": fixed_snippet }). ' +
    'Do not modify tests. Keep edits minimal and syntactically valid.';

  const userPrompt = [
    `Target file: ${targetFile}`,
    `Issue to fix: ${issueSummary}`,
    previousError ? `Previous test failure to repair:\n${previousError.slice(0, 1200)}` : '',
    `Current file content:\n${fileContent}`,
  ].filter(Boolean).join('\n\n');

  const t0 = Date.now();

  // Tier A: Cloud OpenAI-compatible endpoint (Groq / OpenRouter / Gemini / OpenAI)
  if (process.env.LLM_API_KEY) {
    const baseUrl = (process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, '');
    const model = process.env.LLM_MODEL || 'llama-3.3-70b-versatile';
    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const raw = data?.choices?.[0]?.message?.content || '';
      return {
        providerUsed: 'llm_cloud',
        modelUsed: model,
        latencyMs: Date.now() - t0,
        patch: parseStructuredPatch(raw),
      };
    }
  }

  // Tier B: Local Ollama GPU-pinned (num_ctx=4096 prevents CPU spill)
  const ollamaUrl = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const ollamaModel = process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b';
  const res = await fetchImpl(`${ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: ollamaModel,
      stream: false,
      format: 'json',
      keep_alive: '10m',
      options: {
        num_ctx: Number(process.env.OLLAMA_NUM_CTX || 4096),
        temperature: 0.1,
      },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`ollama_http_${res.status}`);
  }
  const data = await res.json();
  const raw = data?.message?.content || '';
  return {
    providerUsed: 'llm_ollama_live',
    modelUsed: ollamaModel,
    latencyMs: Date.now() - t0,
    patch: parseStructuredPatch(raw),
  };
}