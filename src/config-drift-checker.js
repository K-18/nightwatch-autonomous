import fs from 'node:fs';
import path from 'node:path';

function readTextSafe(filePath) {
  try {
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  } catch {
    return null;
  }
}

function stripHashComments(text) {
  return String(text || '')
    .split('\n')
    .map((line) => {
      const idx = line.indexOf('#');
      return idx === -1 ? line : line.slice(0, idx);
    })
    .join('\n');
}

function stripHclComments(text) {
  let out = '';
  let i = 0;
  const s = String(text || '');
  while (i < s.length) {
    if (s[i] === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2);
      i = end === -1 ? s.length : end + 2;
      continue;
    }
    if (s[i] === '/' && s[i + 1] === '/') {
      const nl = s.indexOf('\n', i + 2);
      out += '\n';
      i = nl === -1 ? s.length : nl + 1;
      continue;
    }
    if (s[i] === '#') {
      const nl = s.indexOf('\n', i + 1);
      out += '\n';
      i = nl === -1 ? s.length : nl + 1;
      continue;
    }
    out += s[i];
    i += 1;
  }
  return out;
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
  const clean = stripHashComments(text);
  const info = { nodeMajor: null, exposedPort: null, hasUser: false, hasHealthcheck: false, hasCopyGlob: false };
  for (const rawLine of clean.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('FROM node:')) info.nodeMajor = extractLeadingDigits(line.slice(10));
    if (line.startsWith('EXPOSE ')) info.exposedPort = extractLeadingDigits(line.slice(7));
    if (line.startsWith('USER ') && !line.startsWith('USER root')) info.hasUser = true;
    if (line.startsWith('HEALTHCHECK ')) info.hasHealthcheck = true;
    if (line.startsWith('COPY ') && line.includes('*')) info.hasCopyGlob = true;
  }
  return info;
}

function parseComposeConfig(text) {
  const clean = stripHashComments(text);
  const info = { ports: [], envPort: null, hasCpu: false, hasMem: false, hasRestart: false };
  for (const rawLine of clean.split('\n')) {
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
    const text = stripHashComments(readTextSafe(path.join(wfDir, name)) || '');
    for (const rawLine of text.split('\n')) {
      const idx = rawLine.indexOf('node-version:');
      if (idx === -1) continue;
      const major = extractLeadingDigits(rawLine.slice(idx + 13));
      if (major) versions.push({ file: `.github/workflows/${name}`, major });
    }
  }
  return versions;
}

function collectFilesInDirs(repoRoot, subdirs, extensions) {
  const found = [];
  for (const sub of subdirs) {
    const dir = path.join(repoRoot, sub);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
    for (const name of fs.readdirSync(dir)) {
      if (extensions.some((ext) => name.endsWith(ext))) {
        found.push({ rel: `${sub}/${name}`, full: path.join(dir, name) });
      }
    }
  }
  return found;
}

function auditK8sManifests(repoRoot, docker, findings, filesChecked) {
  const manifests = collectFilesInDirs(repoRoot, ['k8s', 'deploy'], ['.yml', '.yaml']);
  for (const item of manifests) {
    const text = stripHashComments(readTextSafe(item.full) || '');
    filesChecked.push(item.rel);
    if (text.includes(':latest')) {
      findings.push({ severity: 'HIGH', kind: 'K8S_FLOATING_TAG', detail: `${item.rel} uses mutable :latest image tag` });
    }
    if (text.includes('privileged: true')) {
      findings.push({ severity: 'CRITICAL', kind: 'K8S_PRIVILEGED_CONTAINER', detail: `${item.rel} runs a privileged container` });
    }
    if (text.includes('kind: Deployment') && !text.includes('limits:')) {
      findings.push({ severity: 'MEDIUM', kind: 'K8S_NO_RESOURCE_LIMITS', detail: `${item.rel} Deployment missing resources.limits` });
    }
    if (text.includes('kind: Deployment') && !text.includes('readinessProbe:')) {
      findings.push({ severity: 'MEDIUM', kind: 'K8S_NO_READINESS_PROBE', detail: `${item.rel} Deployment missing readinessProbe` });
    }
    const portIdx = text.indexOf('containerPort:');
    if (docker?.exposedPort && portIdx !== -1) {
      const k8sPort = extractLeadingDigits(text.slice(portIdx + 14));
      if (k8sPort && k8sPort !== docker.exposedPort) {
        findings.push({ severity: 'HIGH', kind: 'K8S_PORT_DRIFT', detail: `${item.rel} containerPort ${k8sPort} mismatches Dockerfile EXPOSE ${docker.exposedPort}` });
      }
    }
  }
  return manifests.length;
}

function auditTerraformConfigs(repoRoot, findings, filesChecked) {
  const tfFiles = collectFilesInDirs(repoRoot, ['infra', 'terraform'], ['.tf']);
  for (const name of fs.readdirSync(repoRoot)) {
    if (name.endsWith('.tf')) tfFiles.push({ rel: name, full: path.join(repoRoot, name) });
  }
  for (const item of tfFiles) {
    const text = stripHclComments(readTextSafe(item.full) || '');
    filesChecked.push(item.rel);
    if (text.includes('0.0.0.0/0')) {
      findings.push({ severity: 'HIGH', kind: 'TF_OPEN_CIDR', detail: `${item.rel} exposes 0.0.0.0/0 ingress/egress CIDR` });
    }
    if (text.includes('encrypted = false') || text.includes('storage_encrypted = false')) {
      findings.push({ severity: 'HIGH', kind: 'TF_UNENCRYPTED_STORAGE', detail: `${item.rel} disables storage encryption` });
    }
    if (text.includes('provider "') && !text.includes('required_version') && !text.includes('version =')) {
      findings.push({ severity: 'MEDIUM', kind: 'TF_UNPINNED_PROVIDER', detail: `${item.rel} declares provider without version pinning` });
    }
  }
  return tfFiles.length;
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
    if (!stripHashComments(sonarText).includes('sonar.projectKey=')) {
      findings.push({ severity: 'MEDIUM', kind: 'SONAR_KEY_MISSING', detail: 'sonar-project.properties missing sonar.projectKey' });
    }
  }

  const k8sChecked = auditK8sManifests(repoRoot, docker, findings, filesChecked);
  const tfChecked = auditTerraformConfigs(repoRoot, findings, filesChecked);

  return {
    ok: findings.length === 0,
    filesChecked,
    driftCount: findings.length,
    findings,
    summary: {
      dockerNodeMajor: docker?.nodeMajor || null,
      exposedPort: docker?.exposedPort || null,
      workflowsChecked: wfVersions.length,
      k8sChecked,
      tfChecked
    },
    tirionBrief: findings.length === 0
      ? `Zero config drift across ${filesChecked.length} infrastructure file(s) (comment-stripped Docker/Compose/CI/Sonar/K8s/TF).`
      : `Resolve ${findings.length} config drift finding(s) across ${filesChecked.join(', ')} in isolated worktree.`
  };
}