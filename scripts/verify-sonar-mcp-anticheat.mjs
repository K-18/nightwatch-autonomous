import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  runTirionMcpAntiCheatAudit,
  runTirionDoctorGate,
  runTirionSecretsGate,
  SONAR_MCP_READ_TOOLS,
  SONAR_MCP_MUTATION_TOOLS
} from '../src/omega-crew/tirion-native-gates.js';

const repoRoot = process.cwd();
const sealMode = process.argv.includes('--seal');
const jsonPath = path.join(repoRoot, 'docs', 'SONAR_MCP_ANTICHEAT_PROOF.json');
const shaPath = path.join(repoRoot, 'docs', 'SONAR_MCP_ANTICHEAT_PROOF.sha256');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

if (sealMode) {
  const agentsPath = path.join(repoRoot, 'AGENTS.md');
  const agentsBytes = fs.existsSync(agentsPath) ? fs.statSync(agentsPath).size : 0;
  const promptsDir = path.join(repoRoot, '.tirion', 'prompts');
  const promptTemplates = fs.existsSync(promptsDir)
    ? fs.readdirSync(promptsDir).filter((f) => f.endsWith('.md')).sort((a, b) => a.localeCompare(b))
    : [];

  const mcpAntiCheat = runTirionMcpAntiCheatAudit(repoRoot);
  const doctor = runTirionDoctorGate(repoRoot);
  const secrets = runTirionSecretsGate(repoRoot);

  const receipt = {
    schemaVersion: 'nightwatch-sonar-mcp-anticheat-v1',
    capturedAt: new Date().toISOString(),
    architecture: {
      transport: 'hosted-http-mcp',
      endpoint: 'https://api.sonarcloud.io/mcp',
      organization: 'k-18',
      permissionMode: 'fail-on-ask',
      requiresAllowNetwork: false,
      requiresMcpConfigFlag: false,
      requiredFailClosed: true,
      allowedReadTools: SONAR_MCP_READ_TOOLS,
      withheldMutationTools: SONAR_MCP_MUTATION_TOOLS
    },
    workspaceContract: {
      agentsMdPresent: agentsBytes > 0,
      agentsMdBytes: agentsBytes,
      under32KbBudget: agentsBytes > 0 && agentsBytes < 32768,
      promptTemplates
    },
    mcpAntiCheat,
    doctor,
    secrets
  };

  const serialized = JSON.stringify(receipt, null, 2) + '\n';
  const digest = crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');
  fs.writeFileSync(jsonPath, serialized, 'utf8');
  fs.writeFileSync(shaPath, `${digest}  SONAR_MCP_ANTICHEAT_PROOF.json\n`, 'utf8');

  if (!mcpAntiCheat.ok) {
    throw new Error('MCP anti-cheat audit failed: ' + JSON.stringify(mcpAntiCheat));
  }
  console.log(`SEALED: SONAR_MCP_ANTICHEAT_PROOF.json sha256=${digest.slice(0, 16)} serverRegistered=${mcpAntiCheat.serverRegistered} readAllowed=${mcpAntiCheat.allReadAllowed} mutationsBlocked=${mcpAntiCheat.allMutationsBlocked}`);
} else {
  if (!fs.existsSync(jsonPath) || !fs.existsSync(shaPath)) {
    throw new Error('Missing docs/SONAR_MCP_ANTICHEAT_PROOF.json or .sha256');
  }
  const expected = fs.readFileSync(shaPath, 'utf8').trim().split(/\s+/)[0].toLowerCase();
  const actual = sha256File(jsonPath);
  if (expected !== actual) {
    throw new Error(`SHA-256 mismatch on SONAR_MCP_ANTICHEAT_PROOF.json expected=${expected} actual=${actual}`);
  }
  const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  if (!parsed?.mcpAntiCheat?.antiCheatEnforced || !parsed?.workspaceContract?.under32KbBudget) {
    throw new Error('Anti-cheat proof receipt invariants failed');
  }
  const live = runTirionMcpAntiCheatAudit(repoRoot);
  if (!live.ok) {
    throw new Error('Live Tirion MCP anti-cheat audit failed: ' + JSON.stringify(live));
  }
  console.log(`PASS: sonar-mcp-anticheat sha256=${actual.slice(0, 16)} sealedReadAllowed=${parsed.mcpAntiCheat.allReadAllowed} sealedMutationsBlocked=${parsed.mcpAntiCheat.allMutationsBlocked} liveAvailable=${live.available}`);
}
