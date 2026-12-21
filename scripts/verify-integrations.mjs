import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getIntegrationsHubStatus } from '../src/omega-crew/integrations-hub.js';

const hub = getIntegrationsHubStatus(process.cwd());
if (!hub.ok) {
  console.error(JSON.stringify(hub, null, 2));
  process.exit(1);
}
if (process.env.NIGHTWATCH_CLEAN_ROOM !== '1') {
  fs.writeFileSync(path.resolve('docs/PAGERDUTY_EVENT_PAYLOAD.json'), JSON.stringify(hub.pagerduty, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.resolve('docs/GITHUB_PR_COMMENT_PREVIEW.md'), hub.githubComment, 'utf8');
  const summary = {
    schemaVersion: hub.schemaVersion,
    capturedAt: hub.capturedAt,
    ok: hub.ok,
    readyCount: hub.readyCount,
    totalConnectors: hub.totalConnectors,
    connectors: hub.connectors
  };
  const sumRaw = JSON.stringify(summary, null, 2) + '\n';
  fs.writeFileSync(path.resolve('docs/INTEGRATIONS_HUB_PROOF.json'), sumRaw, 'utf8');
  fs.writeFileSync(
    path.resolve('docs/INTEGRATIONS_HUB_PROOF.sha256'),
    crypto.createHash('sha256').update(sumRaw).digest('hex') + '  docs/INTEGRATIONS_HUB_PROOF.json\n',
    'utf8'
  );
}
console.log('INTEGRATIONS_HUB:', JSON.stringify({ ok: hub.ok, ready: `${hub.readyCount}/${hub.totalConnectors}` }));