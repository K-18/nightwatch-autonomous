/* NightWatch Autonomous — OffscreenCanvas Background Thread Compositor */
let canvas = null;
let ctx = null;
let width = 960;
let height = 540;
let paused = false;
let mx = 0.5;
let my = 0.5;
let scrollRatio = 0;
let cycleNorm = 0.08;
let tick = 0;
let seed = 817263549;
const motes = [];

function nextUnit() {
  let x = seed;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  seed = x >>> 0;
  return seed / 4294967295;
}

function initMotes() {
  motes.length = 0;
  for (let i = 0; i < 48; i += 1) {
    motes.push({
      x: nextUnit(),
      y: nextUnit(),
      vx: (nextUnit() - 0.5) * 0.0007,
      vy: (nextUnit() - 0.5) * 0.0005,
      r: 1.1 + nextUnit() * 1.8,
      hue: i % 3 === 0 ? '56, 189, 248' : i % 3 === 1 ? '52, 211, 153' : '251, 191, 36'
    });
  }
}

function drawFrame() {
  if (ctx && !paused) {
    tick += 0.018;
    ctx.clearRect(0, 0, width, height);

    const cx = width * (0.5 + (mx - 0.5) * 0.2);
    const cy = height * (0.45 + (my - 0.5) * 0.16);
    const ringRadius = 60 + cycleNorm * Math.min(width, height) * 0.34;

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(251, 191, 36, ${(0.08 + scrollRatio * 0.1).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(cx, cy, ringRadius * 0.64, tick, tick + Math.PI * 1.35);
    ctx.stroke();

    for (const m of motes) {
      m.x = (m.x + m.vx + 1) % 1;
      m.y = (m.y + m.vy + 1) % 1;
      const px = m.x * width;
      const py = m.y * height;
      const a = 0.25 + 0.35 * Math.sin(tick * 2 + m.x * 10);
      ctx.fillStyle = `rgba(${m.hue}, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(px, py, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  setTimeout(drawFrame, 33);
}

globalThis.addEventListener('message', (ev) => {
  if (ev.origin && ev.origin !== globalThis.location?.origin) return;
  const msg = ev.data || {};
  if (msg.type === 'init' && msg.canvas) {
    canvas = msg.canvas;
    width = Number(msg.width || 960);
    height = Number(msg.height || 540);
    canvas.width = width;
    canvas.height = height;
    ctx = canvas.getContext('2d');
    initMotes();
    drawFrame();
    return;
  }
  if (msg.type === 'resize' && canvas) {
    width = Number(msg.width || width);
    height = Number(msg.height || height);
    canvas.width = width;
    canvas.height = height;
    return;
  }
  if (msg.type === 'state') {
    if (typeof msg.paused === 'boolean') paused = msg.paused;
    if (typeof msg.mx === 'number') mx = msg.mx;
    if (typeof msg.my === 'number') my = msg.my;
    if (typeof msg.scrollRatio === 'number') scrollRatio = msg.scrollRatio;
    if (typeof msg.cycleNorm === 'number') cycleNorm = msg.cycleNorm;
  }
});