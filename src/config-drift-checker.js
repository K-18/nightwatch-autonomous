import fs from 'node:fs';
import path from 'node:path';

function readTextSafe(filePath) {
  try {
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  } catch {
    return null;
  }
}

function extractLeadingDigits(raw) {
  let out = '';
  for (const ch of String(raw || '').trim()) {
    if (ch >= '0' && ch <= '9') out += ch;
    else if (out.length > 0) break;
  }
  return out ? Number(out) : null;
}

function parseDockerConfig(text) {
  const info = { nodeMajor: null, exposedPort: null, hasUser: false, hasHealthcheck: false, hasCopyGlob: false };
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('FROM node:')) info.nodeMajor = extractLeadingDigits(line.slice(10));
    if (line.startsWith('EXPOSE ')) info.exposedPort = extractLeadingDigits(line.slice(7));
    if (line.startsWith('USER ') && !line.startsWith('USER root')) info.hasUser = true;
    if (line.startsWith('HEALTHCHECK ')) info.hasHealthcheck = true;
    if (line.startsWith('COPY ') && line.includes('*')) info.hasCopyGlob = true;
  }
  return info;
}

function parseComposeConfig(text) {
  const info = { ports: [], envPort: null, hasCpu: false, hasMem: false, hasRestart: false };
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line.startsWith('cpus:')) info.hasCpu = true;
    if (line.startsWith('mem_limit:')) info.hasMem = true;
    if (line.startsWith('restart:')) info.hasRestart = true;
    if (line.includes('PORT=')) info.envPort = extractLeadingDigits(line.split('PORT=')[1]);
    if (line.startsWith('- "') && line.includes(':')) {
      const pair = line.slice(3).replaceAll('"', '').split(':');
      const containerPort = extractLeadingDigits(pair[1]);
      if (containerPort) info.ports.push(containerPort);
    }
  }
  return info;
}

function parseWorkflowNodeVersions(repoRoot) {
  const wfDir = path.join(repoRoot, '.github', 'workflows');
  const versions = [];
  if (!fs.existsSync(wfDir)) return versions;
  for (const name of fs.readdirSync(wfDir)) {
    if (!name.endsWith('.yml') && !name.endsWith('.yaml')) continue;
    const text = readTextSafe(path.join(wfDir, name)) || '';
    for (const rawLine of text.split('\n')) {
      const idx = rawLine.indexOf('node-version:');
      if (idx === -1) continue;
      const major = extractLeadingDigits(rawLine.slice(idx + 13));
      if (major) versions.push({ file: `.github/workflows/${name}`, major });
    }
  }
  return versions;
}

function auditDockerSecurity(docker, findings) {
  if (!docker.hasUser) findings.push({ severity: 'HIGH', kind: 'DOCKER_ROOT_USER', detail: 'Dockerfile lacks non-root USER directive' });
  if (!docker.hasHealthcheck) findings.push({ severity: 'MEDIUM', kind: 'DOCKER_NO_HEALTHCHECK', detail: 'Dockerfile lacks HEALTHCHECK directive' });
  if (docker.hasCopyGlob) findings.push({ severity: 'HIGH', kind: 'DOCKER_COPY_GLOB', detail: 'Dockerfile uses wildcard glob in COPY' });
}

function auditComposeAlignment(docker, compose, findings) {
  if (docker?.exposedPort && compose.ports.length > 0 && !compose.ports.includes(docker.exposedPort)) {
    findings.push({ severity: 'HIGH', kind: 'PORT_DRIFT', detail: `Dockerfile EXPOSE ${docker.exposedPort} mismatches compose ports [${compose.ports.join(',')}]` });
  }
  if (docker?.exposedPort && compose.envPort && docker.exposedPort !== compose.envPort) {
    findings.push({ severity: 'MEDIUM', kind: 'ENV_PORT_DRIFT', detail: `Dockerfile EXPOSE ${docker.exposedPort} mismatches compose PORT=${compose.envPort}` });
  }
  if (!compose.hasCpu || !compose.hasMem) {
    findings.push({ severity: 'MEDIUM', kind: 'COMPOSE_NO_LIMITS', detail: 'docker-compose.yml should declare both cpus and mem_limit' });
  }
}

function auditWorkflowAlignment(docker, wfVersions, findings) {
  if (!docker?.nodeMajor) return;
  for (const wf of wfVersions) {
    if (wf.major !== docker.nodeMajor) {
      findings.push({ severity: 'HIGH', kind: 'NODE_VERSION_DRIFT', detail: `${wf.file} uses Node ${wf.major} while Dockerfile uses Node ${docker.nodeMajor}` });
    }
  }
}

export function scanConfigDrift(repoRoot) {
  const findings = [];
  const filesChecked = [];

  const dockerText = readTextSafe(path.join(repoRoot, 'Dockerfile'));
  const composeText = readTextSafe(path.join(repoRoot, 'docker-compose.yml'));
  const sonarText = readTextSafe(path.join(repoRoot, 'sonar-project.properties'));
  const wfVersions = parseWorkflowNodeVersions(repoRoot);

  const docker = dockerText ? parseDockerConfig(dockerText) : null;
  if (docker) {
    filesChecked.push('Dockerfile');
    auditDockerSecurity(docker, findings);
  }
  if (composeText) {
    filesChecked.push('docker-compose.yml');
    auditComposeAlignment(docker, parseComposeConfig(composeText), findings);
  }
  if (wfVersions.length > 0) {
    filesChecked.push(...new Set(wfVersions.map((w) => w.file)));
    auditWorkflowAlignment(docker, wfVersions, findings);
  }
  if (sonarText !== null) {
    filesChecked.push('sonar-project.properties');
    if (!sonarText.includes('sonar.projectKey=')) {
      findings.push({ severity: 'MEDIUM', kind: 'SONAR_KEY_MISSING', detail: 'sonar-project.properties missing sonar.projectKey' });
    }
  }

  return {
    ok: findings.length === 0,
    filesChecked,
    driftCount: findings.length,
    findings,
    summary: {
      dockerNodeMajor: docker?.nodeMajor || null,
      exposedPort: docker?.exposedPort || null,
      workflowsChecked: wfVersions.length
    },
    tirionBrief: findings.length === 0
      ? `Zero config drift across ${filesChecked.length} infrastructure file(s).`
      : `Resolve ${findings.length} config drift finding(s) across ${filesChecked.join(', ')} in isolated worktree.`
  };
}