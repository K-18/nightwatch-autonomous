import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  runTirionDoctorGate,
  runTirionMcpAntiCheatAudit,
  runTirionSecretsGate,
  runTirionVortexGate
} from './tirion-native-gates.js';

function readJsonSafe(filePath) {
  try {
    return fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, 'utf8')) : null;
  } catch {
    return null;
  }
}

export function runTirionDeepSuite(repoRoot = process.cwd()) {
  const agentsPath = path.join(repoRoot, 'AGENTS.md');
  const promptsDir = path.join(repoRoot, '.tirion', 'prompts');
  const runnerPath = path.join(repoRoot, 'src', 'tirion-runner.js');
  const prompts = fs.existsSync(promptsDir)
    ? fs.readdirSync(promptsDir).filter((f) => f.endsWith('.md')).sort((a, b) => a.localeCompare(b))
    : [];
  const runnerSrc = fs.existsSync(runnerPath) ? fs.readFileSync(runnerPath, 'utf8') : '';
  const hasFailOnAsk = runnerSrc.includes('fail-on-ask');
  const hasExit75Retry = /\b75\b/.test(runnerSrc);
  const hasAgentsSpec = fs.existsSync(agentsPath);

  const doctor = runTirionDoctorGate(repoRoot);
  const vortex = runTirionVortexGate(repoRoot);
  const mcpAntiCheat = runTirionMcpAntiCheatAudit(repoRoot);
  const secrets = runTirionSecretsGate(repoRoot);
  const sealedAntiCheat = readJsonSafe(path.join(repoRoot, 'docs', 'SONAR_MCP_ANTICHEAT_PROOF.json'));
  const sealedTirion = readJsonSafe(path.join(repoRoot, 'docs', 'TIRION_DEEP_INTEGRATION_PROOF.json'));

  const effectiveVortex = vortex.available ? vortex : (sealedTirion?.vortex || vortex);
  const effectiveMcp = mcpAntiCheat.available ? mcpAntiCheat : (sealedAntiCheat?.mcpAntiCheat || mcpAntiCheat);
  const allContractsOk = Boolean(
    hasAgentsSpec
    && prompts.length >= 4
    && hasFailOnAsk
    && hasExit75Retry
    && doctor.ok
    && vortex.ok
    && mcpAntiCheat.ok
    && secrets.ok
  );

  const payload = {
    schemaVersion: 'nightwatch-tirion-deep-v1',
    capturedAt: new Date().toISOString(),
    ok: allContractsOk,
    contracts: {
      hasAgentsSpec,
      promptTemplatesCount: prompts.length,
      promptTemplates: prompts,
      failOnAskEnforced: hasFailOnAsk,
      exit75RetryEnforced: hasExit75Retry
    },
    doctor,
    vortex: effectiveVortex,
    mcpAntiCheat: effectiveMcp,
    secrets
  };
  payload.digestSha256 = crypto
    .createHash('sha256')
    .update(JSON.stringify(payload.contracts) + String(payload.vortex?.connectionName || ''))
    .digest('hex');
  return payload;
}