import { scanDocsDrift } from './docs-drift-checker.js';
import { scanConfigDrift } from './config-drift-checker.js';
import { triageOvernightAlerts } from './alert-triage-desk.js';
import { buildEnterpriseStatus } from './enterprise-governance.js';

function formatSection(title, lines) {
  return [`### ${title}`, ...lines, ''].join('\n');
}

export function buildRemediationPack(repoRoot) {
  const docs = scanDocsDrift(repoRoot);
  const config = scanConfigDrift(repoRoot);
  const triage = triageOvernightAlerts(repoRoot);
  const enterprise = buildEnterpriseStatus(repoRoot);

  const healthy = docs.ok && config.ok && enterprise.ledgerIntegrity.ok && !enterprise.breaker.tripped;
  const status = healthy ? 'GREEN_READY_TO_MERGE' : 'ACTION_REQUIRED';

  const summaryLines = [
    `- **Overall Verdict:** \`${status}\``,
    `- **Docs Drift Crew:** ${docs.driftCount} issue(s) across ${docs.filesScanned} file(s)`,
    `- **Config Drift Crew:** ${config.driftCount} issue(s) across ${config.filesChecked.length} infra file(s)`,
    `- **Alert Triage Desk:** ${triage.rawCount} events -> ${triage.uniqueCount} clusters (${triage.noiseReductionPct}% noise reduction)`,
    `- **Governance & Ledger:** ${enterprise.authMode} · Breaker \`${enterprise.breaker.state}\` ($${enterprise.breaker.spentUsd}/$${enterprise.breaker.maxUsd}) · Ledger SHA-256 head \`${String(enterprise.ledgerIntegrity.headHash || '0').slice(0, 16)}\``
  ];

  const actionLines = [];
  for (const f of docs.findings.slice(0, 5)) actionLines.push(`- [Docs] ${f.kind} in \`${f.file}\`: ${f.target || f.script}`);
  for (const f of config.findings.slice(0, 5)) actionLines.push(`- [Config/${f.severity}] ${f.kind}: ${f.detail}`);
  if (actionLines.length === 0) {
    actionLines.push('- Zero drift or integrity anomalies detected. Safe to merge via `gh pr merge --squash`.');
  }

  const prMarkdown = [
    '## NightWatch Autonomous — 8 AM SRE Remediation & Handover Pack',
    '',
    formatSection('8-Crew Telemetry Summary', summaryLines),
    formatSection('Recommended Morning Actions', actionLines),
    triage.runbookPatch,
    '',
    '```bash',
    'npm run verify:cleanroom',
    '```'
  ].join('\n');

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    status,
    crewsCovered: 8,
    docs,
    config,
    triage,
    enterprise: {
      authMode: enterprise.authMode,
      breaker: enterprise.breaker,
      ledgerIntegrity: enterprise.ledgerIntegrity
    },
    prMarkdown
  };
}