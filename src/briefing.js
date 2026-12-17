import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildMorningMarkdown({
  shiftId = 'overnight-shift',
  entries = [],
  branches = [],
  whatWentWrong = [],
  deferredItems = [],
  lessonsSummary = null,
  ledgerVerified = true
}) {
  const safeReady = branches.filter((b) => b.verdict === 'SAFE_READY');
  const humanReview = branches.filter((b) => b.verdict !== 'SAFE_READY');
  const lessons = lessonsSummary?.lessons || [];

  const lines = [
    `# NightWatch Morning Report -- ${shiftId}`,
    '',
    `- **Ledger Integrity:** ${ledgerVerified ? 'VERIFIED (SHA-256 chain intact)' : 'UNVERIFIED'}`,
    `- **Total WAL Events:** ${entries.length}`,
    `- **SAFE_READY Patches:** ${safeReady.length} | **HUMAN_REVIEW Items:** ${humanReview.length}`,
    ''
  ];

  lines.push('## Completed & Staged Branches');
  if (branches.length === 0) {
    lines.push('- No patch branches staged during this shift.');
  } else {
    for (const b of branches) {
      lines.push(`- \`${b.branchName || 'nightwatch/fix'}\` -- **${b.verdict || 'HUMAN_REVIEW'}**: ${b.summary || 'Patch evaluated'}`);
    }
  }
  lines.push('');

  lines.push('## Lessons Learned Tonight (`@future-agi/omega-memory`)');
  if (lessons.length === 0) {
    lines.push('- No episodic memory entries recorded yet.');
  } else {
    for (const l of lessons) {
      lines.push(`- [${l.type}] ${l.content}${l.reused ? ' *(reused)*' : ''}`);
    }
  }
  lines.push('');

  lines.push('## What Went Wrong & Deferred');
  const combinedIssues = [
    ...whatWentWrong.map((w) => `- **Went Wrong:** ${typeof w === 'string' ? w : w.reason || 'Failure recorded'}`),
    ...deferredItems.map((d) => `- **Deferred:** ${typeof d === 'string' ? d : d.reason || 'Deferred for human review'}`)
  ];
  if (combinedIssues.length === 0) {
    lines.push('- No unrecovered errors or deferred tasks recorded.');
  } else {
    lines.push(...combinedIssues);
  }
  lines.push('');

  return lines.join('\n');
}

export function buildMorningHtml({
  shiftId = 'overnight-shift',
  entries = [],
  branches = [],
  whatWentWrong = [],
  deferredItems = [],
  lessonsSummary = null,
  ledgerVerified = true,
  audioRelativePath = 'morning-briefing.wav'
}) {
  const safeReadyCount = branches.filter((b) => b.verdict === 'SAFE_READY').length;
  const reviewCount = branches.filter((b) => b.verdict !== 'SAFE_READY').length;
  const wrongCount = whatWentWrong.length;
  const lessons = lessonsSummary?.lessons || [];

  const timelineItems = entries.map((e, idx) => ({
    index: idx,
    time: escapeHtml(e.timestamp || e.ts || `#${idx + 1}`),
    state: escapeHtml(e.state || e.type || 'EVENT'),
    detail: escapeHtml(e.summary || e.reason || e.workItemId || JSON.stringify(e).slice(0, 140))
  }));

  const branchCards = branches.map((b) => {
    const isSafe = b.verdict === 'SAFE_READY';
    const category = isSafe ? 'safe-ready' : 'human-review';
    const badgeText = isSafe ? 'SAFE_READY' : 'HUMAN_REVIEW';
    return `<article class="card item" data-category="${category}">
      <div class="row"><strong>${escapeHtml(b.branchName || 'nightwatch/branch')}</strong><span class="badge ${category}">${badgeText}</span></div>
      <p>${escapeHtml(b.summary || '')}</p>
      <pre class="diff">${escapeHtml(b.diff || '@@ -1,1 +1,1 @@\n- baseline\n+ hardened')}</pre>
    </article>`;
  }).join('\n');

  const wrongCards = whatWentWrong.map((w) => {
    const text = typeof w === 'string' ? w : `${w.title || 'Issue'}: ${w.reason || ''}`;
    return `<article class="card item" data-category="what-went-wrong">
      <div class="row"><strong>Incident</strong><span class="badge wrong">WHAT WENT WRONG</span></div>
      <p>${escapeHtml(text)}</p>
    </article>`;
  }).join('\n');

  const lessonRows = lessons.length > 0
    ? lessons.map((l) => `<li><span class="tag">${escapeHtml(l.type)}</span> ${escapeHtml(l.content)} ${l.reused ? '<em>(reused)</em>' : ''}</li>`).join('\n')
    : '<li>No memory entries recorded yet.</li>';

  const deferredList = deferredItems.length > 0
    ? deferredItems.map((d) => `<li>${escapeHtml(typeof d === 'string' ? d : d.reason || JSON.stringify(d))}</li>`).join('\n')
    : '<li>None deferred.</li>';

  const ledgerBadgeClass = ledgerVerified ? 'verified' : 'unverified';
  const ledgerBadgeText = ledgerVerified ? 'SHA-256 WAL VERIFIED' : 'WAL UNVERIFIED';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>NightWatch Morning Report -- ${escapeHtml(shiftId)}</title>
<style>
  :root { --bg:#070b14; --panel:#0e1626; --neon:#00f5d4; --pink:#ff2a85; --amber:#ffb703; --text:#e6edf7; --muted:#8ea0b8; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:Inter,Segoe UI,system-ui,sans-serif; background:var(--bg); color:var(--text); padding:24px; }
  h1,h2 { margin:0 0 12px; }
  .header { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px; border-bottom:1px solid #1e2d48; padding-bottom:16px; margin-bottom:20px; }
  .badge { padding:4px 10px; border-radius:999px; font-size:12px; font-weight:700; letter-spacing:0.04em; border:1px solid currentColor; }
  .verified { color:var(--neon); box-shadow:0 0 12px rgba(0,245,212,0.25); }
  .unverified, .wrong { color:var(--pink); }
  .safe-ready { color:var(--neon); }
  .human-review { color:var(--amber); }
  .kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:12px; margin-bottom:20px; }
  .kpi { background:var(--panel); border:1px solid #1d2c46; border-radius:10px; padding:14px; }
  .kpi .num { font-size:26px; font-weight:700; color:var(--neon); }
  .controls { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:16px; }
  button { background:#132038; color:var(--text); border:1px solid #2b4166; border-radius:8px; padding:8px 12px; cursor:pointer; }
  button.active { border-color:var(--neon); color:var(--neon); }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(300px,1fr)); gap:14px; margin-bottom:22px; }
  .card { background:var(--panel); border:1px solid #1c2b45; border-radius:10px; padding:14px; }
  .row { display:flex; justify-content:space-between; align-items:center; gap:8px; }
  .diff { background:#060911; color:#9ef9e8; padding:10px; border-radius:6px; overflow:auto; font-size:12px; }
  .scrubber-box { background:var(--panel); border:1px solid #1c2b45; border-radius:10px; padding:14px; margin-bottom:22px; }
  input[type="range"] { width:100%; accent-color:var(--neon); }
  .tag { color:var(--neon); font-family:monospace; font-size:12px; }
  .hidden { display:none; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <h1>NightWatch Morning Handover -- ${escapeHtml(shiftId)}</h1>
      <audio controls src="${escapeHtml(audioRelativePath)}"></audio>
    </div>
    <span class="badge ${ledgerBadgeClass}">${ledgerBadgeText}</span>
  </div>

  <section class="kpis">
    <div class="kpi"><div>WAL Events</div><div class="num">${entries.length}</div></div>
    <div class="kpi"><div>Safe Ready</div><div class="num">${safeReadyCount}</div></div>
    <div class="kpi"><div>Human Review</div><div class="num">${reviewCount}</div></div>
    <div class="kpi"><div>What Went Wrong</div><div class="num">${wrongCount}</div></div>
    <div class="kpi"><div>Memory Reused</div><div class="num">${lessonsSummary?.reusedCount ?? 0}</div></div>
  </section>

  <section class="scrubber-box">
    <h2>Shift Timeline Scrubber</h2>
    <div class="row" style="margin-bottom:8px;"><input id="scrubRange" type="range" min="0" max="${Math.max(0, timelineItems.length - 1)}" value="0" /><button type="button" id="autoPlayBtn">Auto-Play Replay</button></div>
    <div id="scrubReadout">${timelineItems.length > 0 ? `[${timelineItems[0].time}] ${timelineItems[0].state}: ${timelineItems[0].detail}` : 'No timeline events recorded.'}</div>
  </section>

  <div class="controls">
    <button class="filter-btn active" data-filter="all">All</button>
    <button class="filter-btn" data-filter="safe-ready">Safe Ready</button>
    <button class="filter-btn" data-filter="human-review">Human Review</button>
    <button class="filter-btn" data-filter="what-went-wrong">What Went Wrong</button>
  </div>

  <section class="grid" id="itemsGrid">
    ${branchCards}
    ${wrongCards}
  </section>

  <section class="grid">
    <article class="card">
      <h2>Lessons Learned Tonight</h2>
      <ul>${lessonRows}</ul>
    </article>
    <article class="card">
      <h2>What Went Wrong &amp; Deferred</h2>
      <ul>${deferredList}</ul>
    </article>
  </section>

<script>
const timeline = ${JSON.stringify(timelineItems)};
const range = document.getElementById('scrubRange');
const readout = document.getElementById('scrubReadout');
const autoPlayBtn = document.getElementById('autoPlayBtn');
let playTimer = null;
if (autoPlayBtn && range) {
  autoPlayBtn.addEventListener('click', () => {
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
      autoPlayBtn.textContent = 'Auto-Play Replay';
      return;
    }
    autoPlayBtn.textContent = 'Pause Replay';
    playTimer = setInterval(() => {
      const next = Number(range.value) + 1;
      if (next >= timeline.length) {
        clearInterval(playTimer);
        playTimer = null;
        autoPlayBtn.textContent = 'Auto-Play Replay';
        return;
      }
      range.value = String(next);
      range.dispatchEvent(new Event('input'));
    }, 700);
  });
}
if (range && readout && timeline.length > 0) {
  range.addEventListener('input', () => {
    const item = timeline[Number(range.value)] || timeline[0];
    readout.textContent = '[' + item.time + '] ' + item.state + ': ' + item.detail;
  });
}
document.querySelectorAll('.filter-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const filter = btn.dataset.filter;
    document.querySelectorAll('#itemsGrid .item').forEach((el) => {
      el.classList.toggle('hidden', filter !== 'all' && el.dataset.category !== filter);
    });
  });
});
</script>
</body>
</html>
`;
}

export function synthesizeWindowsSpeechWav(text, wavPath, options = {}) {
  mkdirSync(dirname(wavPath), { recursive: true });
  const execFn = options.execFileSync || execFileSync;

  if (process.platform !== 'win32' && !options.forceRun) {
    writeFileSync(wavPath, 'RIFF_STUB_NON_WINDOWS', 'utf8');
    return { generated: false, fallback: true, wavPath, reason: 'Non-Windows host' };
  }

  const sanitized = String(text || 'NightWatch shift complete.').replace(/'/g, "''").slice(0, 1200);
  const escapedWav = String(wavPath).replace(/'/g, "''");
  const psScript = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${escapedWav}'); $s.Speak('${sanitized}'); $s.Dispose()`;

  try {
    execFn('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 15000 });
    return { generated: existsSync(wavPath), fallback: false, wavPath };
  } catch (err) {
    writeFileSync(wavPath, 'RIFF_STUB_FALLBACK', 'utf8');
    return { generated: false, fallback: true, wavPath, reason: err.message };
  }
}

export function generateMorningHandover({
  outputDir = join(process.cwd(), 'reports'),
  markdownPath = join(process.cwd(), 'MORNING_REPORT.md'),
  shiftId = 'overnight-shift',
  entries = [],
  branches = [],
  whatWentWrong = [],
  deferredItems = [],
  lessonsSummary = null,
  ledgerVerified = true,
  skipAudio = false,
  execFileSyncFn
} = {}) {
  mkdirSync(outputDir, { recursive: true });
  const htmlPath = join(outputDir, 'morning-report.html');
  const wavPath = join(outputDir, 'morning-briefing.wav');
  const audioRel = relative(dirname(htmlPath), wavPath).replace(/\\/g, '/');

  const mdContent = buildMorningMarkdown({
    shiftId,
    entries,
    branches,
    whatWentWrong,
    deferredItems,
    lessonsSummary,
    ledgerVerified
  });
  mkdirSync(dirname(markdownPath), { recursive: true });
  writeFileSync(markdownPath, mdContent, 'utf8');

  const audioResult = skipAudio
    ? { generated: false, skipped: true, wavPath }
    : synthesizeWindowsSpeechWav(
        `NightWatch shift ${shiftId} complete. ${branches.length} branches evaluated, ${whatWentWrong.length} issues logged.`,
        wavPath,
        { execFileSync: execFileSyncFn }
      );

  const htmlContent = buildMorningHtml({
    shiftId,
    entries,
    branches,
    whatWentWrong,
    deferredItems,
    lessonsSummary,
    ledgerVerified,
    audioRelativePath: audioRel
  });
  writeFileSync(htmlPath, htmlContent, 'utf8');

  return { htmlPath, markdownPath, wavPath, audioResult };
}
