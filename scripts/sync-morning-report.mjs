import fs from 'node:fs';
import path from 'node:path';
import { buildRemediationPack } from '../src/remediation-pack.js';
import { executeAutonomousRemediation } from '../src/crew-executor.js';

const repoRoot = process.cwd();
const handoverPath = path.join(repoRoot, 'docs', 'MORNING_HANDOVER.json');
const pack = buildRemediationPack(repoRoot);
const dryRemediate = executeAutonomousRemediation(repoRoot, { dryRun: true });

if (fs.existsSync(handoverPath)) {
  const existing = JSON.parse(fs.readFileSync(handoverPath, 'utf8'));
  existing.nineCrewPlatform = {
    syncedAt: pack.generatedAt,
    crewsCovered: pack.crewsCovered,
    status: pack.status,
    readinessScore: pack.readinessScore,
    docsDriftCount: pack.docs.driftCount,
    configDriftCount: pack.config.driftCount,
    alertNoiseReductionPct: pack.triage.noiseReductionPct,
    issueCount: pack.issues.issueCount,
    correlationCount: pack.correlations.length,
    atomicStateStore: 'O_EXCL_LOCK_O1_HEAD_CACHE',
    commentStrippedScanner: true,
    webhookIngress: ['github-issues', 'alerts'],
    autoRemediateDryRun: {
      beforeDrift: dryRemediate.beforeDrift,
      pendingFixes: dryRemediate.appliedFixes.length,
      patchHash: dryRemediate.patchHash
    }
  };
  fs.writeFileSync(handoverPath, JSON.stringify(existing, null, 2) + '\n', 'utf8');
  console.log(`[MORNING SYNC] Updated docs/MORNING_HANDOVER.json (readiness=${pack.readinessScore}/100, crews=9)`);
} else {
  console.log('[MORNING SYNC] docs/MORNING_HANDOVER.json not found; skipped.');
}