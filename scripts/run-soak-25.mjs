import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { verifyOmegaEvidenceIntegrity } from '@future-agi/omega-core';
import { verifyTelemetryChain } from '../src/omega-crew/state-authority.js';
import { verifyShiftEvidenceBundle } from '../src/omega-crew/merkle-proof.js';
import { inspectWorktrees } from '../src/omega-crew/worktree-hygiene.js';
import { verifyPromotionLedgerFile } from '../src/omega-crew/omega-promotion-ledger.js';

function assertSoak(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function waitForCycles(ckptPath, targetCount, timeoutMs) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const ckpt = readJsonSafe(ckptPath);
      if (ckpt && Array.isArray(ckpt.completedCycles) && ckpt.completedCycles.length >= targetCount) {
        clearInterval(timer);
        resolve(ckpt);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error(`Timeout waiting for ${targetCount} completed cycles in soak test`));
      }
    }, 300);
  });
}

async function runPhaseUntilKill(args, env, ckptPath, killAtCycle, timeoutMs) {
  const child = spawn(process.execPath, ['scripts/run-6h-shift.mjs', ...args], { env, stdio: 'inherit' });
  const exitPromise = new Promise((r) => child.once('exit', (code, signal) => r({ code, signal })));
  try {
    const ckpt = await waitForCycles(ckptPath, killAtCycle, timeoutMs);
    console.log(`\n[SOAK-25] Injecting OS SIGKILL on PID ${child.pid} at Cycle ${ckpt.completedCycles.length}/25 (runId=${ckpt.omegaDurableRunId})...`);
    child.kill('SIGKILL');
    const exitInfo = await exitPromise;
    return { ckpt, exitInfo };
  } catch (err) {
    child.kill('SIGKILL');
    await exitPromise;
    throw err;
  }
}

function verifyAllSoakArtifacts({ outDir, durableRunId, wtBeforeCount }) {
  const ckpt = readJsonSafe(path.join(outDir, 'checkpoint.json'));
  const logText = fs.readFileSync(path.join(outDir, 'shift.log'), 'utf8');
  const chain = verifyTelemetryChain(path.join(outDir, 'telemetry.jsonl'));
  const merkleSeal = readJsonSafe(path.join(outDir, 'merkle-seal.json'));
  const merkleCheck = verifyShiftEvidenceBundle(merkleSeal);
  const promoCheck = verifyPromotionLedgerFile(path.join(outDir, 'omega-promotion-ledger.jsonl'), {
    expectedMinEntries: 25,
    expectedAnchor: ckpt?.promotionAnchor || null
  });
  const evidenceDoc = readJsonSafe(path.join(outDir, 'omega-evidence-proof.json'));
  const evidenceIntegrity = evidenceDoc ? verifyOmegaEvidenceIntegrity(evidenceDoc) : { state: 'missing' };
  const trajectPath = path.join(outDir, 'omega-trajectdb.jsonl');
  const trajectLines = fs.existsSync(trajectPath)
    ? fs.readFileSync(trajectPath, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0)
    : [];
  const wtAfter = inspectWorktrees(process.cwd());
  const expectedCycles = Array.from({ length: 25 }, (_, i) => i + 1);

  assertSoak(ckpt?.status === 'COMPLETED', `Expected COMPLETED, got ${ckpt?.status}`);
  assertSoak(ckpt.omegaDurableRunId === durableRunId, 'Durable run ID drifted on restart #2');
  assertSoak(JSON.stringify(ckpt.completedCycles) === JSON.stringify(expectedCycles), `Cycle ledger mismatch: ${JSON.stringify(ckpt.completedCycles)}`);
  assertSoak(ckpt.restarts === 2, `Expected restarts=2, got ${ckpt.restarts}`);
  assertSoak(logText.includes('SKIPPED_BY_OMEGA_DURABLE_STORE'), 'Missing durable-store skip logs');
  assertSoak(chain.ok && chain.status === 'VERIFIED' && chain.count === 25, `Telemetry chain verification failed: ${JSON.stringify(chain)}`);
  assertSoak(Boolean(ckpt?.promotionAnchor?.anchorDigest && ckpt.promotionAnchor.anchorDigest.length === 64), 'Missing cryptographic promotionAnchor in checkpoint.json');
  assertSoak(promoCheck.ok && promoCheck.chainValid && promoCheck.anchorValid && promoCheck.entries >= 25, `PromotionLedger verification failed: ${JSON.stringify(promoCheck)}`);
  assertSoak(evidenceIntegrity.state === 'verified', `OmegaEvidenceProof verification failed: ${JSON.stringify(evidenceIntegrity)}`);
  assertSoak(trajectLines.length > 0, 'TrajectDB JSONL is empty after 25-cycle soak');
  assertSoak(merkleCheck.ok, `Merkle seal verification failed: ${JSON.stringify(merkleCheck)}`);

  const merkleLabels = new Set((merkleSeal?.leaves || []).map((l) => l.label));
  for (const requiredLeaf of ['omega-evidence-proof', 'omega-trajectdb', 'omega-promotion-ledger']) {
    assertSoak(merkleLabels.has(requiredLeaf), `Merkle bundle missing required Tier 2A/2B leaf: ${requiredLeaf}`);
  }
  assertSoak(wtAfter.activeCount <= wtBeforeCount, `Worktree leak detected: ${wtBeforeCount} -> ${wtAfter.activeCount}`);

  return { chain, merkleCheck, promoCheck, trajectLines: trajectLines.length, activeWorktrees: wtAfter.activeCount };
}

const outDir = path.resolve('runs', '_soak-25-' + Date.now());
fs.mkdirSync(outDir, { recursive: true });
const ckptPath = path.join(outDir, 'checkpoint.json');

const baseEnv = {
  ...process.env,
  NIGHTWATCH_OUT_DIR: outDir,
  NIGHTWATCH_CYCLES: '25',
  NIGHTWATCH_INTERVAL_MS: '150',
  NIGHTWATCH_SKIP_LIVE_REPAIR: '1',
  NIGHTWATCH_SKIP_HANDOVER: '1'
};

let passed = false;
try {
  const wtBefore = inspectWorktrees(process.cwd());
  console.log('[SOAK-25] Phase 1/3: Starting fresh 25-cycle native Omega v1.5.0 shift -> SIGKILL after Cycle 5...');
  const p1 = await runPhaseUntilKill(['--fresh'], baseEnv, ckptPath, 5, 480000);
  const durableRunId = p1.ckpt.omegaDurableRunId;

  console.log('\n[SOAK-25] Phase 2/3: Zero-flag resume from FileDurableRunStore -> SIGKILL after Cycle 15...');
  const p2 = await runPhaseUntilKill([], baseEnv, ckptPath, 15, 900000);
  assertSoak(p2.ckpt.omegaDurableRunId === durableRunId, `Durable run ID drifted on restart #1: ${durableRunId} -> ${p2.ckpt.omegaDurableRunId}`);

  console.log('\n[SOAK-25] Phase 3/3: Second zero-flag resume -> completing Cycles 16..25...');
  const exit3 = await new Promise((resolve) => {
    const child3 = spawn(process.execPath, ['scripts/run-6h-shift.mjs'], { env: baseEnv, stdio: 'inherit' });
    child3.once('exit', resolve);
  });
  assertSoak(exit3 === 0, `Phase 3 exited with status ${exit3}`);

  const summary = verifyAllSoakArtifacts({ outDir, durableRunId, wtBeforeCount: wtBefore.activeCount });
  passed = true;
  console.log(`\n[SOAK-25] PASS: 25/25 cycles | restarts=2 | runId=${durableRunId} | chain=VERIFIED(${summary.chain.headHash.slice(0, 12)}) | promo=VERIFIED(${summary.promoCheck.entries}) | evidence=verified | trajectLines=${summary.trajectLines} | merkle=${summary.merkleCheck.root.slice(0, 12)} | worktrees=${summary.activeWorktrees}`);
} finally {
  if (passed) {
    fs.rmSync(outDir, { recursive: true, force: true });
  } else {
    console.error(`[SOAK-25] Preserved failed soak directory for forensics: ${outDir}`);
  }
}
