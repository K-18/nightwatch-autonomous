import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { handleUiDeepRequest } from '../src/ui-deep-bridge.js';

const execFileAsync = promisify(execFile);
const REPO_ROOT = process.cwd();

function findBrowserBinary() {
  const candidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome'
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

const browser = findBrowserBinary();
if (!browser) {
  console.log('[BROWSER E2E] No local Chromium/Edge binary found; skipping headless DOM dump.');
  process.exit(0);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  if (url.pathname === '/api/ui/stream') {
    res.writeHead(204);
    return res.end();
  }
  if (handleUiDeepRequest(req, res, url, REPO_ROOT)) return;
  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(REPO_ROOT, 'src', 'observatory.html'), 'utf8'));
  }
  if (url.pathname === '/morning') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(REPO_ROOT, 'src', 'morning-daily.html'), 'utf8'));
  }
  res.writeHead(404);
  res.end('Not found');
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nw-e2e-profile-'));

try {
  for (const route of ['/', '/morning']) {
    const { stdout } = await execFileAsync(browser, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--user-data-dir=${profileDir}`,
      '--virtual-time-budget=2500',
      '--dump-dom',
      `http://127.0.0.1:${port}${route}`
    ], { encoding: 'utf8', timeout: 20000, maxBuffer: 10 * 1024 * 1024 });

    assert.ok(stdout.includes('nwDeepWorkbench'), `Route ${route} failed to mount #nwDeepWorkbench`);
    assert.ok(stdout.includes('nwDayJobBtn'), `Route ${route} failed to mount #nwDayJobBtn`);
    assert.ok(stdout.includes('nwConfigDriftBtn'), `Route ${route} failed to mount #nwConfigDriftBtn`);
    assert.ok(stdout.includes('nwRemediationBtn'), `Route ${route} failed to mount #nwRemediationBtn`);
    assert.ok(stdout.includes('nwIssueTriageBtn'), `Route ${route} failed to mount #nwIssueTriageBtn`);
    assert.ok(stdout.includes('nwRunAllCrewsBtn'), `Route ${route} failed to mount #nwRunAllCrewsBtn`);
    assert.ok(stdout.includes('nwMissionBar'), `Route ${route} failed to mount #nwMissionBar`);
    assert.ok(stdout.includes('nwAutoRemediateBtn'), `Route ${route} failed to mount #nwAutoRemediateBtn`);
    assert.ok(stdout.includes('nwExecStrip'), `Route ${route} failed to mount #nwExecStrip`);
    assert.ok(stdout.includes('nwWorktreeBtn'), `Route ${route} failed to mount #nwWorktreeBtn`);
    assert.ok(stdout.includes('nwCrewDiagnostics'), `Route ${route} failed to mount #nwCrewDiagnostics`);
    assert.ok(stdout.includes('nwTopBar'), `Route ${route} failed to mount #nwTopBar`);
  }
  console.log('[BROWSER E2E GREEN] Headless Chromium/Edge rendered / and /morning with #nwDeepWorkbench & #nwDayJobBtn');
} finally {
  server.close();
  fs.rmSync(profileDir, { recursive: true, force: true });
}