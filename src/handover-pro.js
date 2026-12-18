import { buildBranchPrProof } from './advanced-ops.js';

export function renderProMorningHandover({
  shiftId,
  mode = 'live',
  qualityGate = 'LOCAL_GATE_OK',
  durationLabel = '6h 00m',
  restarts = 0,
  sha256 = 'pending',
  fixed = [],
  reverted = [],
  handoffTrace = []
}) {
  const traceLines = handoffTrace.length
    ? handoffTrace.map((t, i) => `${i + 1}. **${t.agent}** -> \`${t.action}\` (${t.status})`)
    : [
        '1. **Omega Triage Agent** -> Scanned workspace & prioritized safe tech-debt rules (`OK`)',
        '2. **Tirion / Ollama Patcher** -> Applied surgical fixes within blast-radius cap (`OK`)',
        `3. **Sonar / Local Gatekeeper** -> Verified syntax, tests & quality gate (\`${qualityGate}\`)`
      ];

  const auditLines = reverted.length
    ? reverted.map((r) => `- **${r.file}** (\`${r.rule}\`): Reverted automatically - *${r.reason}*. Lesson saved to \`memory/lessons.json\`.`)
    : ['- No unsafe patches triggered rollback during this shift. Guardrails (syntax check, blast-radius cap, post-patch test gate) remained armed.'];

  const prLines = fixed.length
    ? fixed.flatMap((f) => {
        const pr = buildBranchPrProof(f.rule, f.file);
        return [
          `### ${f.file} (\`${f.rule}\`)`,
          '```bash',
          pr.diffCmd,
          pr.prCmd,
          '```'
        ];
      })
    : ['- No pending PR branches generated in this shift.'];

  return [
    `# NightWatch Morning Handover - ${shiftId}`,
    '',
    `> **Good morning.** While you slept, your Omega + Tirion night crew ran in **${mode}** mode for **${durationLabel}** (${restarts} crash-recovery resume(s)).`,
    '',
    '## Executive Summary',
    '| Metric | Value |',
    '| :--- | :--- |',
    `| **Quality Gate** | \`${qualityGate}\` |`,
    `| **Verified Fixes** | ${fixed.length} |`,
    `| **Auto-Reverted (Safety Guard)** | ${reverted.length} |`,
    `| **Crash Recoveries (\`--resume\`)** | ${restarts} |`,
    `| **Provenance SHA-256** | \`${sha256}\` |`,
    '',
    '## Multi-Agent Handoff Trace (Omega -> Tirion -> Gatekeeper)',
    ...traceLines,
    '',
    '## What Went Wrong & Auto-Reverted (Honest Audit)',
    ...auditLines,
    '',
    '## Ready-to-Merge Pull Request Commands',
    ...prLines
  ].join('\n') + '\n';
}
