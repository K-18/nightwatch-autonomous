import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(__dirname, 'observatory.html');

function listShifts(runsDir) {
  if (!fs.existsSync(runsDir)) return [];
  return fs.readdirSync(runsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith('shift-'))
    .map((d) => {
      const dir = path.join(runsDir, d.name);
      const logPath = path.join(dir, 'shift.log');
      const mtime = fs.existsSync(logPath) ? fs.statSync(logPath).mtimeMs : fs.statSync(dir).mtimeMs;
      return {
        id: d.name,
        mtime,
        hasReport: fs.existsSync(path.join(dir, 'morning-report.html')),
        hasHandover: fs.existsSync(path.join(dir, 'MORNING_HANDOVER.md'))
      };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

function readLock(runsDir) {
  const lockPath = path.join(runsDir, '.nightwatch.lock');
  if (!fs.existsSync(lockPath)) return { active: false, holder: null };
  try {
    return { active: true, holder: fs.readFileSync(lockPath, 'utf8').trim() || 'active' };
  } catch {
    return { active: true, holder: 'unknown' };
  }
}

function readLogLines(runsDir, shiftId) {
  const safeId = path.basename(shiftId);
  const logPath = path.join(runsDir, safeId, 'shift.log');
  if (!fs.existsSync(logPath)) return [];
  return fs.readFileSync(logPath, 'utf8').split(/\r?\n/).filter(Boolean);
}

export function createDashboardServer({ runsDir = path.resolve('runs'), port = 4173 } = {}) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://localhost:${port}`);

    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(HTML_PATH, 'utf8'));
      return;
    }

    if (url.pathname === '/api/shifts') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ shifts: listShifts(runsDir), lock: readLock(runsDir) }));
      return;
    }

    if (url.pathname.startsWith('/api/shift/')) {
      const id = path.basename(url.pathname.slice('/api/shift/'.length));
      const shifts = listShifts(runsDir);
      const meta = shifts.find((s) => s.id === id) || { id, hasReport: false, hasHandover: false };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ...meta, lock: readLock(runsDir), lines: readLogLines(runsDir, id) }));
      return;
    }

    if (url.pathname.startsWith('/report/')) {
      const id = path.basename(url.pathname.slice('/report/'.length));
      const reportPath = path.join(runsDir, id, 'morning-report.html');
      if (!fs.existsSync(reportPath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Report not generated yet.');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(reportPath, 'utf8'));
      return;
    }

    if (url.pathname === '/api/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
      const requested = url.searchParams.get('shift');
      let sent = 0;
      const push = () => {
        const shifts = listShifts(runsDir);
        const target = requested ? shifts.find((s) => s.id === requested) : shifts[0];
        const lock = readLock(runsDir);
        if (!target) {
          res.write(`data: ${JSON.stringify({ type: 'status', lock, shift: null })}\n\n`);
          return;
        }
        const lines = readLogLines(runsDir, target.id);
        if (lines.length > sent) {
          const batch = lines.slice(sent);
          sent = lines.length;
          res.write(`data: ${JSON.stringify({ type: 'lines', shift: target, lock, lines: batch })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ type: 'heartbeat', shift: target, lock })}\n\n`);
        }
      };
      push();
      const timer = setInterval(push, 800);
      req.on('close', () => clearInterval(timer));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number.parseInt(process.env.PORT || '4173', 10);
  const runsDir = path.resolve(process.env.NIGHTWATCH_RUNS_DIR || 'runs');
  const server = createDashboardServer({ runsDir, port });
  server.listen(port, () => {
    console.log(`NightWatch Observatory live at http://localhost:${port}`);
  });
}
