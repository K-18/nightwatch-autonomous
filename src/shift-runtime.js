import fs from 'node:fs';
import path from 'node:path';
import { buildLoopLedger, summarizeShiftLedgers } from './loop-ledger.js';
import { renderAuditSummarySection } from './handover-audit.js';
import { renderProMorningHandover } from './handover-pro.js';
import { evaluateBlastRadius, assertUnweakenedGate, auditRunsDirectory } from './shift-guard.js';

function writeAtomicUtf8(targetPath, content) {
  const tmpPath = `${targetPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

export function createShiftRuntime({ runsDir, shiftId, mode = 'live', blastLimits = { maxFiles: 8, maxLines: 300 } }) {
  fs.mkdirSync(runsDir, { recursive: true });
  const ledgerPath = path.join(runsDir, `${shiftId}-ledger.jsonl`);
  const handoverPath = path.join(runsDir, `${shiftId}-MORNING_HANDOVER.md`);
  const quarantinePath = path.join(runsDir, `${shiftId}-quarantine.json`);

  function loadLedgers() {
    if (!fs.existsSync(ledgerPath)) return [];
    return fs
      .readFileSync(ledgerPath, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  function loadQuarantine() {
    if (!fs.existsSync(quarantinePath)) return {};
    return JSON.parse(fs.readFileSync(quarantinePath, 'utf8'));
  }

  function recordCycle(input) {
    const existing = loadLedgers();
    const prev = existing.length ? existing[existing.length - 1] : null;
    const cycleNum = input.cycle ?? existing.length + 1;

    // Idempotency guard: do not duplicate an already-recorded cycle on --resume
    const duplicate = existing.find((e) => e.cycle === cycleNum);
    if (duplicate && input.resumedFromCheckpoint) {
      return { ...duplicate, deduplicatedOnResume: true };
    }

    const budget = evaluateBlastRadius(input.proposedChanges || [], blastLimits);
    const gateCheck = assertUnweakenedGate(input.sonarAfter, {
      allowLocalFallback: mode !== 'strict-live'
    });

    const effectiveTirionResults = budget.allowed
      ? (input.tirionResults ?? [])
      : [
          ...(input.tirionResults ?? []),
          ...budget.violations.map((reason) => ({
            file: 'blast-radius',
            status: 'REVERTED',
            reason
          }))
        ];

    const entry = buildLoopLedger({
      cycle: cycleNum,
      parentCycle: input.parentCycle ?? (prev ? prev.cycle : null),
      resumedFromCheckpoint: Boolean(input.resumedFromCheckpoint),
      fallbackUsed: input.fallbackUsed ?? null,
      omegaTargets: input.omegaTargets ?? [],
      tirionResults: effectiveTirionResults,
      deferredTargets: [
        ...(input.deferredTargets ?? []),
        ...(gateCheck.ok ? [] : [{ file: 'sonar-gate', rule: gateCheck.reason, priority: 'blocking' }])
      ],
      sonarBefore: input.sonarBefore ?? null,
      sonarAfter: input.sonarAfter ?? null
    });

    const q = loadQuarantine();
    for (const r of effectiveTirionResults) {
      if (r.status === 'REVERTED' && r.file) {
        const key = `${r.file}::${r.rule || 'unknown'}`;
        q[key] = { count: (q[key]?.count || 0) + 1, lastReason: r.reason || 'rollback', cycle: cycleNum };
      }
    }
    writeAtomicUtf8(quarantinePath, JSON.stringify(q, null, 2) + '\n');

    const nextLines = existing.map((e) => JSON.stringify(e));
    nextLines.push(JSON.stringify({ ...entry, gateCheck, budgetOk: budget.allowed }));
    writeAtomicUtf8(ledgerPath, nextLines.join('\n') + '\n');

    return { ...entry, gateCheck, budgetOk: budget.allowed };
  }

  function writeHandover(meta) {
    const ledgers = loadLedgers();
    const summary = summarizeShiftLedgers(ledgers);
    const secretAudit = auditRunsDirectory(runsDir);
    const baseMd = renderProMorningHandover({
      shiftId,
      mode,
      qualityGate: summary.lastGate !== 'UNKNOWN' ? summary.lastGate : meta.qualityGate,
      durationLabel: meta.durationLabel,
      restarts: Math.max(meta.restarts || 0, summary.resumes),
      sha256: meta.sha256,
      fixed: meta.fixed || [],
      reverted: meta.reverted || [],
      handoffTrace: meta.handoffTrace || []
    });
    const guardSection = [
      '## Guard & Hygiene Audit',
      `- Secret scan across \`runs/\`: ${secretAudit.ok ? 'PASS (0 findings)' : `FAIL (${secretAudit.findings.length} files)`}`,
      `- Quarantined targets: ${Object.keys(loadQuarantine()).length}`,
      ''
    ].join('\n');
    const fullMd = `${baseMd.trimEnd()}\n\n${guardSection}\n${renderAuditSummarySection(ledgers)}`;
    writeAtomicUtf8(handoverPath, fullMd);
    return { handoverPath, ledgerPath, quarantinePath, summary, secretAudit };
  }

  return { ledgerPath, handoverPath, quarantinePath, loadLedgers, loadQuarantine, recordCycle, writeHandover };
}
