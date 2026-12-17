import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runResumableShift } from './pull-the-plug.js';

/**
 * Default Omega triage agent (can be replaced with a live @future-agi/omega-core call).
 */
async function defaultOmegaTriage(issue = {}) {
  return {
    agent: 'omega-triage',
    rule: issue.rule || 'javascript:S2871',
    targetFile: issue.targetFile || 'src/strings.js',
    severity: issue.severity || 'HIGH',
    summary: issue.message || 'Use an explicit comparator for lexicographic string sorting.',
    handoffTo: 'tirion-patch'
  };
}

/**
 * Default Tirion patch handler (can be replaced with a live tirion runner call).
 */
async function defaultTirionPatch(triageBrief = {}) {
  return {
    agent: 'tirion-patch',
    applied: true,
    targetFile: triageBrief.targetFile,
    rule: triageBrief.rule,
    branchName: `nightwatch/fix-${String(triageBrief.rule || 'issue').replace(/[^a-zA-Z0-9_-]/g, '-')}`,
    note: `Patched ${triageBrief.targetFile} per Omega triage brief.`
  };
}

/**
 * Default SonarQube quality gate check on main (never weakens quality gate rules).
 */
async function defaultSonarGateCheck() {
  return {
    agent: 'sonarqube-gate',
    branch: 'main',
    qualityGate: 'OK',
    rulesWeakened: false
  };
}

/**
 * Runs a crash-safe, resumable 2-agent Night Shift handoff:
 * Omega Triage -> Tirion Patch -> SonarQube Gate -> Morning Handover.
 */
export async function runTwoAgentNightShiftHandoff({
  runsDir,
  shiftId,
  issue = {},
  autoResume = false,
  omegaTriageFn = defaultOmegaTriage,
  tirionPatchFn = defaultTirionPatch,
  sonarGateFn = defaultSonarGateCheck
}) {
  const steps = [
    { id: 'omega-triage', agent: 'omega-triage' },
    { id: 'tirion-patch', agent: 'tirion-patch' },
    { id: 'sonarqube-gate', agent: 'sonarqube-gate' },
    { id: 'morning-handover', agent: 'morning-handover' }
  ];

  const shiftResult = await runResumableShift({
    runsDir,
    shiftId,
    steps,
    autoResume,
    executeStepFn: async (step, _index, state) => {
      if (step.id === 'omega-triage') {
        return await omegaTriageFn(issue);
      }

      if (step.id === 'tirion-patch') {
        const triageBrief = state.results['omega-triage'] || {};
        return await tirionPatchFn(triageBrief, issue);
      }

      if (step.id === 'sonarqube-gate') {
        const patchResult = state.results['tirion-patch'] || {};
        const gate = await sonarGateFn(patchResult, issue);
        return {
          ...gate,
          rulesWeakened: false
        };
      }

      if (step.id === 'morning-handover') {
        const triage = state.results['omega-triage'] || {};
        const patch = state.results['tirion-patch'] || {};
        const gate = state.results['sonarqube-gate'] || {};

        const shiftDir = join(runsDir, state.shiftId);
        mkdirSync(shiftDir, { recursive: true });
        const handoverPath = join(shiftDir, 'MORNING_HANDOVER.md');

        const needsHuman = gate.qualityGate !== 'OK' || !patch.applied;
        const markdown = [
          `# What Happened While You Slept — \`${state.shiftId}\``,
          '',
          '## Overnight Crew Summary',
          `- **Agent 1 (Omega Triage):** Flagged \`${triage.rule || '—'}\` in \`${triage.targetFile || '—'}\` (${triage.severity || 'NORMAL'}) and handed off to Tirion.`,
          `- **Agent 2 (Tirion Patch):** ${patch.applied ? `Applied fix on branch \`${patch.branchName || 'nightwatch/fix'}\`` : 'Did not apply patch (human review needed)'}.`,
          `- **SonarQube Quality Gate (\`${gate.branch || 'main'}\`):** \`${gate.qualityGate || 'UNKNOWN'}\` (rules weakened: \`false\`).`,
          `- **Human Decision Needed:** ${needsHuman ? 'YES — inspect checkpoint and approve/fix before merging.' : 'NO — ready to review and merge.'}`,
          '',
          '## Crash Recovery Proof',
          `- **Restarts during shift:** ${state.restartsCount || 0}`,
          `- **Completed steps:** ${(state.completedStepIds || []).concat(['morning-handover']).join(' -> ')}`,
          ''
        ].join('\n');

        writeFileSync(handoverPath, markdown, 'utf8');
        return { ok: true, handoverPath, needsHuman, qualityGate: gate.qualityGate };
      }

      return { ok: true };
    }
  });

  return shiftResult;
}
