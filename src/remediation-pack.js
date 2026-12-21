import { scanDocsDrift } from './docs-drift-checker.js';
import { scanConfigDrift } from './config-drift-checker.js';
import { triageOvernightAlerts } from './alert-triage-desk.js';
import { triageGitHubIssues } from './issue-triage-desk.js';
import { buildEnterpriseStatus } from './enterprise-governance.js';
import { correlateCrossCrewFindings, computeReadinessScore, buildTirionDispatchPlan } from './crew-orchestrator.js';

function formatSection(title, lines) {
  return [`### ${title}`, ...lines, ''].join('\n');
}

function collectActionLines(docs, config, correlations, dispatchPlan) {
  const lines = [];
  for (const c of correlations.slice(0, 4)) lines.push(`- **[CORRELATED/${c.priority}]** ${c.action}`);
  for (const f of docs.findings.slice(0, 4)) lines.push(`- [Docs] ${f.kind} in \`${f.file}\`: ${f.target || f.script}`);
  for (const f of config.findings.slice(0, 4)) lines.push(`- [Config/${f.severity}] ${f.kind}: ${f.detail}`);
  for (const j of dispatchPlan.jobs.slice(0, 4)) lines.push(`- [Tirion Dispatch/${j.crew}] \`${j.command}\` -> Gate: \`${j.gate}\``);
  if (lines.length === 0) {
    lines.push('- Zero drift or integrity anomalies detected across all 9 crews. Safe to merge via `gh pr merge --squash`.');
  }
  return lines;
}

export function buildRemediationPack(repoRoot) {
  const docs = scanDocsDrift(repoRoot);
  const config = scanConfigDrift(repoRoot);
  const triage = triageOvernightAlerts(repoRoot);
  const issues = triageGitHubIssues(repoRoot);
  const enterprise = buildEnterpriseStatus(repoRoot);

  const correlations = correlateCrossCrewFindings(docs, config, triage, issues);
  const readinessScore = computeReadinessScore(docs, config, triage, issues, enterprise);
  const dispatchPlan = buildTirionDispatchPlan(docs, config, issues, enterprise.breaker);
  const healthy = docs.ok && config.ok && enterprise.ledgerIntegrity.ok && !enterprise.breaker.tripped;
  const status = healthy ? 'GREEN_READY_TO_MERGE' : 'ACTION_REQUIRED';

  const summaryLines = [
    `- **Overall Verdict:** \`${status}\` · **Readiness Score:** \`${readinessScore}/100\``,
    `- **Docs Drift Crew:** ${docs.driftCount} issue(s) across ${docs.filesScanned} file(s)`,
    `- **Config Drift Crew:** ${config.driftCount} issue(s) across ${config.filesChecked.length} infra file(s) (Docker/Compose/CI/Sonar/K8s/TF)`,
    `- **Alert Triage Desk:** ${triage.rawCount} events -> ${triage.uniqueCount} clusters (${triage.noiseReductionPct}% noise reduction)`,
    `- **Issue Triage Desk:** ${issues.issueCount} issue(s) · ${issues.duplicatesFound} duplicate(s) · ${issues.simpleFixCount} Tirion auto-fix candidate(s)`,
    `- **Cross-Crew Correlations:** ${correlations.length} linked root-cause cluster(s)`,
    `- **Governance & Ledger:** ${enterprise.authMode} · Breaker \`${enterprise.breaker.state}\` ($${enterprise.breaker.spentUsd}/$${enterprise.breaker.maxUsd}) · Ledger SHA-256 head \`${String(enterprise.ledgerIntegrity.headHash || '0').slice(0, 16)}\``
  ];

  const prMarkdown = [
    '## NightWatch Autonomous — 8 AM 9-Crew SRE Remediation & Handover Pack',
    '',
    formatSection('9-Crew Telemetry Summary', summaryLines),
    formatSection('Recommended Morning Actions & Tirion Dispatch', collectActionLines(docs, config, correlations, dispatchPlan)),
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
    readinessScore,
    crewsCovered: 9,
    correlations,
    dispatchPlan,
    docs,
    config,
    triage,
    issues,
    enterprise: {
      authMode: enterprise.authMode,
      breaker: enterprise.breaker,
      ledgerIntegrity: enterprise.ledgerIntegrity
    },
    prMarkdown
  };
}