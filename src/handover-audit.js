export function renderAuditSummarySection(ledgers = []) {
  if (!Array.isArray(ledgers) || ledgers.length === 0) {
    return '## Loop Audit\n- No ledger entries recorded yet.\n';
  }

  const rows = ledgers.map((l) => {
    const delta = l.gateRegressed ? 'REGRESSED' : l.gateImproved ? 'RECOVERED' : 'HOLD';
    const failCount = Array.isArray(l.failedConditions) ? l.failedConditions.length : 0;
    return `| ${l.cycle} | ${l.resumedFromCheckpoint ? 'yes' : 'no'} | ${l.omegaDedupedCount} | ${l.tirionApplied} | ${l.tirionReverted} | ${l.sonarGateBefore} -> ${l.sonarGateAfter} (${delta}) | ${failCount} | \`${l.checkpointHash}\` |`;
  });

  return [
    '## Omega -> Tirion -> Sonar Cycle Audit',
    '| Cycle | Resumed | Queued | Applied | Reverted | Gate Delta | Failing Conds | Checkpoint |',
    '| ---: | :---: | ---: | ---: | ---: | :--- | ---: | :--- |',
    ...rows,
    ''
  ].join('\n');
}
