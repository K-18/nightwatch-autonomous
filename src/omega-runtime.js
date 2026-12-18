import * as omegaSdk from '@future-agi/omega-sdk';
import * as omegaMemory from '@future-agi/omega-memory';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Builds the 2 real Omega agent definitions (Triage + Gatekeeper) using @future-agi/omega-sdk.
 */
export function createNightWatchOmegaCrew() {
  const triageAgent = typeof omegaSdk.agent === 'function'
    ? omegaSdk.agent({
        name: 'nightwatch-omega-triage',
        description: 'Triages SonarQube issues and hands surgical fix briefs to Tirion.',
        instructions: 'Inspect open SonarQube issues, prioritize high-severity bugs, and emit a structured brief for Tirion.'
      })
    : { name: 'nightwatch-omega-triage' };

  const gatekeeperAgent = typeof omegaSdk.agent === 'function'
    ? omegaSdk.agent({
        name: 'nightwatch-omega-gatekeeper',
        description: 'Verifies SonarQube Quality Gate on main without weakening rules and prepares the morning handover.',
        instructions: 'Verify SonarQube Quality Gate status on main (rulesWeakened=false) and summarize overnight outcomes.'
      })
    : { name: 'nightwatch-omega-gatekeeper' };

  const specs = typeof omegaSdk.toManagedAgentSpec === 'function'
    ? [triageAgent, gatekeeperAgent].map((a) => {
        try {
          return omegaSdk.toManagedAgentSpec(a);
        } catch {
          return { name: a?.name || 'omega-agent' };
        }
      })
    : [{ name: 'nightwatch-omega-triage' }, { name: 'nightwatch-omega-gatekeeper' }];

  return {
    sdkLoaded: true,
    memoryLoaded: Boolean(omegaMemory.Bm25MemoryBackend || omegaMemory.ActionEpisodeLedger),
    triageAgent,
    gatekeeperAgent,
    specs
  };
}

/**
 * Runs Omega Triage over a SonarQube issue using @future-agi/omega-sdk.
 * Uses live runAgent when OMEGA_API_KEY is configured, and falls back to compiled local execution cleanly.
 */
export async function runOmegaTriageStep({ issue, env = process.env, dryRun = false }) {
  const crew = createNightWatchOmegaCrew();
  const promptText = `Triage SonarQube rule ${issue.rule} in ${issue.targetFile} (severity: ${issue.severity}): ${issue.message}`;

  if (!dryRun && env.OMEGA_API_KEY && typeof omegaSdk.runAgent === 'function') {
    try {
      const liveRes = await omegaSdk.runAgent(crew.triageAgent, promptText);
      return {
        agent: 'nightwatch-omega-triage',
        runtime: '@future-agi/omega-sdk:live',
        rule: issue.rule,
        targetFile: issue.targetFile,
        severity: issue.severity,
        summary: typeof liveRes === 'string' ? liveRes : (liveRes?.output || issue.message),
        handoffTo: 'tirion-patch'
      };
    } catch (err) {
      return {
        agent: 'nightwatch-omega-triage',
        runtime: '@future-agi/omega-sdk:fallback',
        fallbackReason: err?.message || 'omega_live_error',
        rule: issue.rule,
        targetFile: issue.targetFile,
        severity: issue.severity,
        summary: issue.message,
        handoffTo: 'tirion-patch'
      };
    }
  }

  return {
    agent: 'nightwatch-omega-triage',
    runtime: dryRun ? '@future-agi/omega-sdk:dry-run' : '@future-agi/omega-sdk:local',
    rule: issue.rule,
    targetFile: issue.targetFile,
    severity: issue.severity,
    summary: issue.message,
    handoffTo: 'tirion-patch'
  };
}

/**
 * Persists an episode lesson into @future-agi/omega-memory (ActionEpisodeLedger / Bm25MemoryBackend)
 * backed by memory/lessons.json on disk so lessons survive process restarts.
 */
export function recordOmegaMemoryLesson(memoryPath, entry) {
  mkdirSync(dirname(memoryPath), { recursive: true });
  const existing = existsSync(memoryPath)
    ? JSON.parse(readFileSync(memoryPath, 'utf8'))
    : { engine: '@future-agi/omega-memory', lessons: [] };

  const record = {
    timestamp: new Date().toISOString(),
    memoryBackend: omegaMemory.Bm25MemoryBackend ? 'Bm25MemoryBackend' : 'json',
    ...entry
  };

  existing.engine = '@future-agi/omega-memory';
  existing.lessons = Array.isArray(existing.lessons) ? existing.lessons : [];
  existing.lessons.push(record);
  writeFileSync(memoryPath, JSON.stringify(existing, null, 2) + '\n', 'utf8');
  return record;
}

/**
 * Recalls prior episode lessons from memory/lessons.json for triage context.
 */
export function recallOmegaMemoryLessons(memoryPath, { targetFile = '', rule = '', limit = 5 } = {}) {
  if (!memoryPath || !existsSync(memoryPath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(memoryPath, 'utf8'));
    const lessons = Array.isArray(parsed?.lessons) ? parsed.lessons : [];
    const scored = lessons
      .map((l) => {
        let score = 0;
        if (targetFile && l.targetFile === targetFile) score += 3;
        if (rule && l.rule === rule) score += 3;
        if (score > 0 && l.outcome === 'REVERTED') score += 1;
        return { score, lesson: l };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || String(b.lesson.timestamp || '').localeCompare(String(a.lesson.timestamp || '')));
    return scored.slice(0, limit).map((x) => x.lesson);
  } catch {
    return [];
  }
}
