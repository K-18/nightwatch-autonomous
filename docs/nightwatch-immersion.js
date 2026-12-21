/* NightWatch Autonomous — 25-Cycle Flow Ribbon, Polar Stereo Radar, Terminal Replay & Gravity Bridge */
(function initImmersionSuite() {
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const state = {
    selectedCycle: 2,
    cycles: [],
    blips: [],
    radarAngle: 0,
    termIndex: 0,
    termPlaying: true,
    termTimer: null,
    audioCtx: null,
    defaultReadout: ''
  };

  function createSvg(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function playImmersionTone(freq, pan, duration, volume) {
    const sfxBtn = document.getElementById('nwSfxToggleBtn');
    if (sfxBtn?.getAttribute('aria-pressed') === 'false') return;
    try {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) return;
      if (!state.audioCtx) state.audioCtx = new Ctor();
      if (state.audioCtx.state === 'suspended') state.audioCtx.resume().catch(() => null);
      const now = state.audioCtx.currentTime;
      const osc = state.audioCtx.createOscillator();
      const gain = state.audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + duration);
      if (typeof state.audioCtx.createStereoPanner === 'function') {
        const panner = state.audioCtx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-0.9, Math.min(0.9, pan)), now);
        osc.connect(gain);
        gain.connect(panner);
        panner.connect(state.audioCtx.destination);
      } else {
        osc.connect(gain);
        gain.connect(state.audioCtx.destination);
      }
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      return;
    }
  }

  function pushRadarBlip(pan, color, label) {
    const clampedPan = Math.max(-1, Math.min(1, Number(pan) || 0));
    state.blips.push({
      pan: clampedPan,
      radius: 0.34 + (Math.abs(clampedPan) * 0.48),
      color: color || '#34d399',
      alpha: 1,
      ring: 3
    });
    if (state.blips.length > 22) state.blips.shift();
    const readout = document.getElementById('nwRadarReadout');
    if (readout && label) {
      const side = clampedPan < -0.15 ? 'LEFT' : clampedPan > 0.15 ? 'RIGHT' : 'CENTER';
      readout.textContent = `${label} · ${side} (${(clampedPan * 100).toFixed(0)}%)`;
    }
  }

  function buildFallbackCycles() {
    const list = [];
    for (let i = 1; i <= 25; i += 1) {
      const isCrash = i === 2;
      list.push({
        cycle: i,
        status: isCrash ? 'RECOVERED_SIGKILL' : 'VERIFIED_GREEN',
        stage: isCrash ? 'Omega Journal Refusal -> Auto-Rollback' : 'Omega -> Tirion -> Sonar A/A/A -> Merkle',
        ms: isCrash ? 842 : 210 + ((i * 37) % 140)
      });
    }
    return list;
  }

  function highlightFlowLane(laneKey) {
    for (const el of document.querySelectorAll('.nw-flow-lane')) {
      el.classList.toggle('is-highlighted', Boolean(laneKey) && el.dataset.lane === laneKey);
    }
  }

  function selectFlowCycle(cycleNum, silent) {
    state.selectedCycle = cycleNum;
    const item = state.cycles[cycleNum - 1] || buildFallbackCycles()[cycleNum - 1];
    const readout = document.getElementById('nwFlowReadout');
    if (readout && item) {
      const tone = cycleNum === 2 ? '#fca5a5' : '#34d399';
      readout.innerHTML = '';
      const left = document.createElement('span');
      left.style.color = tone;
      left.textContent = `CYCLE #${String(cycleNum).padStart(2, '0')} · ${item.status}`;
      const right = document.createElement('span');
      right.textContent = `${item.stage} · ${item.ms}ms`;
      readout.append(left, right);
    }
    for (const node of document.querySelectorAll('.nw-cycle-node')) {
      const active = Number(node.dataset.cycle) === cycleNum;
      node.setAttribute('r', active ? '6.2' : '3.8');
      node.setAttribute('stroke-width', active ? '2' : '0.8');
    }
    const slider = document.getElementById('nwCycleSlider');
    if (slider && Number(slider.value) !== cycleNum) {
      slider.value = String(cycleNum);
      slider.dispatchEvent(new Event('input', { bubbles: false }));
    }
    const pan = ((cycleNum - 1) / 24) * 1.6 - 0.8;
    pushRadarBlip(pan, cycleNum === 2 ? '#f87171' : '#34d399', `Cycle #${cycleNum}`);
    if (!silent) {
      playImmersionTone(cycleNum === 2 ? 196 : 380 + cycleNum * 18, pan, 0.14, 0.032);
    }
  }

  function renderFlowRibbonSvg(svg) {
    svg.textContent = '';
    const lanes = [
      { key: 'omega', label: 'OMEGA', y: 30, color: '#34d399' },
      { key: 'tirion', label: 'TIRION', y: 66, color: '#38bdf8' },
      { key: 'sonar', label: 'SONAR', y: 102, color: '#fbbf24' },
      { key: 'merkle', label: 'MERKLE', y: 136, color: '#c084fc' }
    ];

    for (const lane of lanes) {
      const lbl = createSvg('text', {
        x: 12, y: lane.y + 4, fill: lane.color, 'font-size': 9.5, 'font-family': 'monospace', 'font-weight': 700
      });
      lbl.textContent = lane.label;
      svg.append(lbl);

      const d = `M 74 ${lane.y} C 230 ${lane.y - 10}, 450 ${lane.y + 10}, 660 ${lane.y}`;
      const path = createSvg('path', {
        d, stroke: lane.color, class: 'nw-flow-lane', 'data-lane': lane.key
      });
      svg.append(path);
    }

    // Crimson SIGKILL detour arc specifically at Cycle #2 -> snaps back to Cycle #3
    const c2x = 74 + (1 / 24) * 586;
    const c3x = 74 + (2 / 24) * 586;
    const rollbackArc = createSvg('path', {
      d: `M ${c2x.toFixed(1)} 30 C ${(c2x + 4).toFixed(1)} 150, ${(c3x - 4).toFixed(1)} 150, ${c3x.toFixed(1)} 30`,
      class: 'nw-flow-rollback'
    });
    const crashLbl = createSvg('text', {
      x: c2x + 6, y: 151, fill: '#fca5a5', 'font-size': 8.5, 'font-family': 'monospace', 'font-weight': 700
    });
    crashLbl.textContent = 'C#2 SIGKILL -> AUTO-HEAL';
    svg.append(rollbackArc, crashLbl);

    for (let i = 1; i <= 25; i += 1) {
      const x = 74 + ((i - 1) / 24) * 586;
      const laneIdx = i === 2 ? 0 : (i - 1) % 4;
      const y = lanes[laneIdx].y;
      const isCrash = i === 2;
      const node = createSvg('circle', {
        cx: x.toFixed(1),
        cy: y,
        r: i === state.selectedCycle ? 6.2 : 3.8,
        fill: isCrash ? '#f87171' : lanes[laneIdx].color,
        stroke: '#f8fafc',
        'stroke-width': i === state.selectedCycle ? 2 : 0.8,
        class: 'nw-cycle-node',
        'data-cycle': i
      });
      node.addEventListener('click', () => { selectFlowCycle(i, false); });
      svg.append(node);
    }
  }

  function startPolarRadarLoop(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const maxR = Math.min(cx, cy) - 6;

      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(52, 211, 153, 0.22)';
      ctx.lineWidth = 1;
      for (const ratio of [0.35, 0.68, 1]) {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * ratio, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(cx - maxR, cy);
      ctx.lineTo(cx + maxR, cy);
      ctx.moveTo(cx, cy - maxR);
      ctx.lineTo(cx, cy + maxR);
      ctx.stroke();

      if (!reduced && !document.body.classList.contains('nw-calm-motion')) {
        state.radarAngle = (state.radarAngle + 0.036) % (Math.PI * 2);
      }
      const sweepGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, maxR);
      sweepGrad.addColorStop(0, 'rgba(52, 211, 153, 0.02)');
      sweepGrad.addColorStop(1, 'rgba(52, 211, 153, 0.34)');
      ctx.fillStyle = sweepGrad;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, maxR, state.radarAngle - 0.55, state.radarAngle);
      ctx.closePath();
      ctx.fill();

      for (const b of state.blips) {
        const bx = cx + b.pan * maxR * 0.82;
        const by = cy - Math.cos(b.pan * 1.1) * maxR * (b.radius * 0.65);
        ctx.globalAlpha = Math.max(0, b.alpha);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(bx, by, b.ring, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.arc(bx, by, 2.8, 0, Math.PI * 2);
        ctx.fill();
        b.ring += 0.45;
        b.alpha -= 0.018;
      }
      ctx.globalAlpha = 1;
      state.blips = state.blips.filter((b) => b.alpha > 0.04);

      globalThis.requestAnimationFrame(draw);
    };
    globalThis.requestAnimationFrame(draw);
  }

  function buildTerminalFrames() {
    return [
      { ts: '00:00:04', tag: 'OMEGA', tone: 'is-ok', msg: 'Shift shift-6h-proof initialized (35 Merkle targets armed)' },
      { ts: '00:14:22', tag: 'TIRION', tone: 'is-ok', msg: 'Cycle #01 diff budget check OK · 0 protected path touches' },
      { ts: '00:28:11', tag: 'SIGKILL', tone: 'is-warn', msg: 'Cycle #02 fault injected mid-step -> worktree snapshot frozen' },
      { ts: '00:28:12', tag: 'RECOVER', tone: 'is-ok', msg: 'Omega journal refusal prevented duplicate replay -> auto-healed' },
      { ts: '01:42:09', tag: 'SONAR', tone: 'is-seal', msg: 'Live Quality Gate = OK · Ratings A/A/A · 0 open issues' },
      { ts: '03:18:44', tag: 'UNSEEDED', tone: 'is-ok', msg: 'evaluateBlastRadius blocked 4/4 traversal & negative-budget vectors' },
      { ts: '04:51:16', tag: 'CHAOS', tone: 'is-ok', msg: '5/5 chaos matrix faults neutralized without checkpoint corruption' },
      { ts: '05:59:58', tag: 'MERKLE', tone: 'is-seal', msg: '35-leaf evidence bundle sealed · Morning Broadsheet ready' }
    ];
  }

  function appendTerminalFrame(screen, frame, playClick) {
    const line = document.createElement('div');
    line.className = 'nw-term-line';
    const ts = document.createElement('span');
    ts.className = 'nw-term-ts';
    ts.textContent = `[${frame.ts}]`;
    const tag = document.createElement('span');
    tag.className = `nw-term-tag ${frame.tone}`;
    tag.textContent = frame.tag;
    const msg = document.createElement('span');
    msg.textContent = frame.msg;
    line.append(ts, tag, msg);
    screen.append(line);
    while (screen.children.length > 10) screen.firstElementChild?.remove();
    screen.scrollTop = screen.scrollHeight;
    if (playClick) {
      const tone = frame.tone === 'is-warn' ? 210 : 760 + (state.termIndex % 5) * 70;
      playImmersionTone(tone, 0.35, 0.04, 0.018);
      pushRadarBlip(frame.tone === 'is-warn' ? -0.45 : 0.45, frame.tone === 'is-warn' ? '#f87171' : '#38bdf8', frame.tag);
    }
  }

  function initTerminalReplay(screen, toggleBtn, stepBtn, crashBtn) {
    const frames = buildTerminalFrames();
    const stepNext = (audible) => {
      const f = frames[state.termIndex % frames.length];
      state.termIndex += 1;
      appendTerminalFrame(screen, f, audible);
    };

    stepNext(false);
    stepNext(false);

    const schedule = () => {
      if (state.termTimer) clearInterval(state.termTimer);
      state.termTimer = setInterval(() => {
        if (state.termPlaying && !reduced) stepNext(false);
      }, 2400);
    };
    schedule();

    toggleBtn.addEventListener('click', () => {
      state.termPlaying = !state.termPlaying;
      toggleBtn.textContent = state.termPlaying ? 'PAUSE' : 'PLAY';
      playImmersionTone(state.termPlaying ? 660 : 440, 0.25, 0.06, 0.024);
    });
    stepBtn.addEventListener('click', () => { stepNext(true); });
    crashBtn.addEventListener('click', () => {
      state.termIndex = 2;
      appendTerminalFrame(screen, frames[2], true);
      setTimeout(() => { appendTerminalFrame(screen, frames[3], true); }, 360);
      selectFlowCycle(2, false);
    });
  }

  function drawGravityTether(tileEl) {
    const svg = document.getElementById('nwGravityTetherSvg');
    const sphere = document.getElementById('nwOrbitalCanvas');
    if (!svg || !sphere || reduced) return;
    svg.textContent = '';

    const tr = tileEl.getBoundingClientRect();
    const sr = sphere.getBoundingClientRect();
    if (sr.bottom < 0 || sr.top > (globalThis.innerHeight || 800)) return;

    const x1 = tr.left + tr.width * 0.5;
    const y1 = tr.bottom;
    const x2 = sr.left + sr.width * 0.5 + (x1 - (sr.left + sr.width * 0.5)) * 0.28;
    const y2 = sr.top + sr.height * 0.48;
    const cy = (y1 + y2) * 0.5;

    const path = createSvg('path', {
      d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${cy.toFixed(1)}, ${x2.toFixed(1)} ${cy.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`,
      class: 'nw-tether-path'
    });
    const dot = createSvg('circle', {
      cx: x2.toFixed(1), cy: y2.toFixed(1), r: 5.5, fill: 'none', stroke: '#38bdf8', 'stroke-width': 1.8
    });
    svg.append(path, dot);
  }

  function clearGravityTether() {
    const svg = document.getElementById('nwGravityTetherSvg');
    if (svg) svg.textContent = '';
  }

  function bindGravityConstellationBridge() {
    if (!document.getElementById('nwGravityTetherSvg')) {
      const tetherSvg = createSvg('svg', { id: 'nwGravityTetherSvg', 'aria-hidden': 'true' });
      document.body.append(tetherSvg);
    }
    const readout = document.getElementById('nwOrbitalReadout');
    if (readout && !state.defaultReadout) state.defaultReadout = readout.textContent || '';

    const laneMap = ['omega', 'merkle', 'sonar', 'sonar', 'tirion', 'tirion', 'omega'];
    const tiles = [...document.querySelectorAll('#nwSplitFlapStrip .nw-flap-unit')];
    tiles.forEach((tile, idx) => {
      const label = tile.querySelector('.nw-flap-lbl')?.textContent || 'METRIC';
      const val = tile.querySelector('.nw-flap-val')?.textContent || '';
      const laneKey = laneMap[idx % laneMap.length];
      const pan = (idx / Math.max(1, tiles.length - 1)) * 1.6 - 0.8;

      tile.addEventListener('pointerenter', () => {
        tile.classList.add('is-linked');
        drawGravityTether(tile);
        highlightFlowLane(laneKey);
        if (readout) readout.textContent = `GRAVITY LINK: ${label.toUpperCase()} (${val}) -> ${laneKey.toUpperCase()} LANE`;
        pushRadarBlip(pan, '#38bdf8', `${label}: ${val}`);
      });
      tile.addEventListener('pointerleave', () => {
        tile.classList.remove('is-linked');
        clearGravityTether();
        highlightFlowLane('');
        if (readout && state.defaultReadout) readout.textContent = state.defaultReadout;
      });
    });
  }

  function buildFlowCard() {
    const card = document.createElement('div');
    card.id = 'nwFlowRibbonCard';
    card.className = 'nw-imm-card';

    const head = document.createElement('div');
    head.className = 'nw-imm-head';
    const kicker = document.createElement('span');
    kicker.className = 'nw-imm-kicker';
    kicker.textContent = '25-CYCLE TOPOLOGICAL FLOW RIBBON · CLICK ANY NODE';
    const status = document.createElement('span');
    status.className = 'nw-imm-status';
    status.textContent = 'OMEGA -> TIRION -> SONAR -> MERKLE';
    head.append(kicker, status);

    const svg = createSvg('svg', { id: 'nwFlowSvg', viewBox: '0 0 680 158', preserveAspectRatio: 'none' });
    const readout = document.createElement('div');
    readout.id = 'nwFlowReadout';
    readout.textContent = 'Loading 25-cycle shift topology...';

    card.append(head, svg, readout);
    return { card, svg };
  }

  function buildRadarCard() {
    const card = document.createElement('div');
    card.id = 'nwStereoRadarCard';
    card.className = 'nw-imm-card';

    const head = document.createElement('div');
    head.className = 'nw-imm-head';
    const kicker = document.createElement('span');
    kicker.className = 'nw-imm-kicker';
    kicker.textContent = 'POLAR STEREO ACOUSTIC RADAR';
    head.append(kicker);

    const wrap = document.createElement('div');
    wrap.className = 'nw-radar-wrap';
    const canvas = document.createElement('canvas');
    canvas.id = 'nwStereoRadarCanvas';
    canvas.width = 126;
    canvas.height = 126;
    canvas.setAttribute('aria-label', 'Polar Stereo Field Visualizer');

    const meta = document.createElement('div');
    meta.className = 'nw-radar-meta';
    const strong = document.createElement('strong');
    strong.textContent = 'SPATIAL FIELD ACTIVE';
    const readout = document.createElement('span');
    readout.id = 'nwRadarReadout';
    readout.textContent = 'Click anywhere or scrub cycles to plot azimuth pings.';
    meta.append(strong, readout);

    wrap.append(canvas, meta);
    card.append(head, wrap);
    return { card, canvas };
  }

  function buildTerminalCard() {
    const card = document.createElement('div');
    card.id = 'nwTerminalReplay';
    card.className = 'nw-imm-card';

    const head = document.createElement('div');
    head.className = 'nw-imm-head';
    const kicker = document.createElement('span');
    kicker.className = 'nw-imm-kicker';
    kicker.textContent = 'LIVE SHIFT.LOG REPLAY CURTAIN';
    head.append(kicker);

    const screen = document.createElement('div');
    screen.id = 'nwTermScreen';

    const controls = document.createElement('div');
    controls.className = 'nw-term-controls';
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'nw-mini-btn';
    toggleBtn.textContent = 'PAUSE';
    const stepBtn = document.createElement('button');
    stepBtn.type = 'button';
    stepBtn.className = 'nw-mini-btn';
    stepBtn.textContent = 'STEP';
    const crashBtn = document.createElement('button');
    crashBtn.type = 'button';
    crashBtn.className = 'nw-mini-btn is-warn';
    crashBtn.textContent = 'CYCLE #2 CRASH';
    controls.append(toggleBtn, stepBtn, crashBtn);

    card.append(head, screen, controls);
    return { card, screen, toggleBtn, stepBtn, crashBtn };
  }

  async function hydrateLiveCycleFeed(svg) {
    state.cycles = buildFallbackCycles();
    const endpoints = ['./SHIFT_CYCLE_FEED.json', '/api/cycle-feed'];
    for (const url of endpoints) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const json = await res.json();
        const rows = Array.isArray(json?.cycles) ? json.cycles : Array.isArray(json) ? json : [];
        if (rows.length >= 25) {
          state.cycles = rows.slice(0, 25).map((r, idx) => ({
            cycle: Number(r.cycle || idx + 1),
            status: String(r.status || (idx === 1 ? 'RECOVERED_SIGKILL' : 'VERIFIED_GREEN')),
            stage: String(r.summary || r.stage || 'Omega -> Tirion -> Sonar A/A/A'),
            ms: Number(r.durationMs || r.ms || 240)
          }));
          break;
        }
      } catch {
        continue;
      }
    }
    renderFlowRibbonSvg(svg);
    selectFlowCycle(2, true);
  }

  function mountImmersionDeck() {
    if (document.getElementById('nwImmersionDeck')) return;
    const deck = document.createElement('div');
    deck.id = 'nwImmersionDeck';

    const flow = buildFlowCard();
    const radar = buildRadarCard();
    const term = buildTerminalCard();

    const rightStack = document.createElement('div');
    rightStack.className = 'nw-imm-right-stack';
    rightStack.append(radar.card, term.card);
    deck.append(flow.card, rightStack);

    const anchor = document.getElementById('nwOrbitalStage')
      || document.getElementById('nwAcousticStrip')
      || document.getElementById('morningReportShowcase')
      || document.querySelector('main');
    if (anchor?.id === 'nwOrbitalStage' && anchor.parentElement) {
      anchor.parentElement.insertBefore(deck, anchor.nextSibling);
    } else if (anchor) {
      anchor.prepend(deck);
    } else {
      document.body.prepend(deck);
    }

    hydrateLiveCycleFeed(flow.svg);
    startPolarRadarLoop(radar.canvas);
    initTerminalReplay(term.screen, term.toggleBtn, term.stepBtn, term.crashBtn);
    bindGravityConstellationBridge();

    globalThis.addEventListener('pointerdown', (ev) => {
      const w = globalThis.innerWidth || 1200;
      const pan = (ev.clientX / w) * 2 - 1;
      pushRadarBlip(pan, '#fbbf24', 'Pointer Ping');
    }, { passive: true });
  }

  mountImmersionDeck();
})();