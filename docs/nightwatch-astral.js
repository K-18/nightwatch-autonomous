/* NightWatch Autonomous — Spring Smoothness, 3D Hyperspace Star-Stream, Silk Attractors & Autonomous Director */
(function initAstralChoreography() {
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const state = {
    seed: 739182645,
    autopilot: !reduced,
    lastInputTs: Date.now() - 12000,
    phaseIdx: 0,
    mxTarget: 0.5,
    myTarget: 0.45,
    mxLerp: 0.5,
    myLerp: 0.45,
    scrollTarget: 0,
    scrollLerp: 0,
    lastRawY: 0,
    velLerp: 0,
    warpBoost: 0,
    bloomBoost: 0,
    rings: [],
    audioCtx: null
  };

  function nextUnit() {
    let x = state.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    state.seed = x >>> 0;
    return state.seed / 4294967295;
  }

  function isMotionSuppressed() {
    return reduced
      || document.hidden
      || document.body.classList.contains('nw-calm-motion')
      || document.body.classList.contains('nw-eco-gpu')
      || document.body.classList.contains('nw-stage-projector');
  }

  function playWarpChord() {
    const sfxBtn = document.getElementById('nwSfxToggleBtn');
    if (sfxBtn?.getAttribute('aria-pressed') === 'false') return;
    try {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) return;
      if (!state.audioCtx) state.audioCtx = new Ctor();
      const ctx = state.audioCtx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => null);
      const now = ctx.currentTime;

      const sweep = ctx.createOscillator();
      const sweepGain = ctx.createGain();
      sweep.type = 'triangle';
      sweep.frequency.setValueAtTime(110, now);
      sweep.frequency.exponentialRampToValueAtTime(523.25, now + 1.35);
      sweepGain.gain.setValueAtTime(0.001, now);
      sweepGain.gain.linearRampToValueAtTime(0.048, now + 0.5);
      sweepGain.gain.exponentialRampToValueAtTime(0.0006, now + 1.6);
      sweep.connect(sweepGain);
      sweepGain.connect(ctx.destination);
      sweep.start(now);
      sweep.stop(now + 1.65);

      const bloomNotes = [523.25, 659.25, 783.99, 987.77, 1174.66];
      bloomNotes.forEach((hz, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const start = now + 1.15 + idx * 0.08;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(hz, start);
        g.gain.setValueAtTime(0.0008, start);
        g.gain.exponentialRampToValueAtTime(0.032, start + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0005, start + 1.4);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 1.45);
      });
    } catch {
      return;
    }
  }

  function buildStarField(count) {
    const stars = [];
    for (let i = 0; i < count; i += 1) {
      stars.push({
        x: (nextUnit() - 0.5) * 2.2,
        y: (nextUnit() - 0.5) * 2.2,
        z: 0.08 + nextUnit() * 0.92,
        pz: 1,
        hue: i % 3 === 0 ? '251, 191, 36' : i % 3 === 1 ? '56, 189, 248' : '52, 211, 153'
      });
    }
    return stars;
  }

  function resetStar(star) {
    star.x = (nextUnit() - 0.5) * 2.2;
    star.y = (nextUnit() - 0.5) * 2.2;
    star.z = 0.96 + nextUnit() * 0.04;
    star.pz = star.z;
  }

  function drawSilkRibbons(ctx, w, h, t, scrollRatio, bloom) {
    const configs = [
      { ampY: h * 0.14, freq: 1.8, speed: 0.42, yOff: h * 0.32, col: '56, 189, 248', alpha: 0.12 },
      { ampY: h * 0.16, freq: 2.3, speed: -0.34, yOff: h * 0.52, col: '192, 132, 252', alpha: 0.10 },
      { ampY: h * 0.13, freq: 1.5, speed: 0.29, yOff: h * 0.70, col: '251, 191, 36', alpha: 0.10 + scrollRatio * 0.08 + bloom * 0.14 }
    ];

    for (const cfg of configs) {
      ctx.beginPath();
      const segments = 32;
      for (let i = 0; i <= segments; i += 1) {
        const u = i / segments;
        const x = u * w;
        const waveA = Math.sin(u * Math.PI * cfg.freq + t * cfg.speed + state.mxLerp * 1.6);
        const waveB = Math.cos(u * Math.PI * (cfg.freq * 1.7) - t * cfg.speed * 0.7);
        const y = cfg.yOff + (waveA * 0.65 + waveB * 0.35) * cfg.ampY;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = `rgba(${cfg.col}, ${cfg.alpha.toFixed(3)})`;
      ctx.lineWidth = 1.6 + bloom * 1.4;
      ctx.stroke();
    }
  }

  function drawVolumetricRings(ctx, cx, cy, maxDim) {
    for (const ring of state.rings) {
      ring.r += ring.speed;
      ring.alpha *= 0.962;
      ctx.strokeStyle = `rgba(${ring.col}, ${ring.alpha.toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    state.rings = state.rings.filter((r) => r.alpha > 0.025 && r.r < maxDim * 1.15);
  }

  function drawStarStream(ctx, stars, w, h, cx, cy, speed) {
    const focal = Math.min(w, h) * 0.62;
    for (const s of stars) {
      s.pz = s.z;
      s.z -= speed;
      if (s.z <= 0.03) {
        resetStar(s);
        continue;
      }
      const sx = cx + (s.x / s.z) * focal;
      const sy = cy + (s.y / s.z) * focal;
      const px = cx + (s.x / s.pz) * focal;
      const py = cy + (s.y / s.pz) * focal;
      if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) {
        resetStar(s);
        continue;
      }
      const proximity = 1 - s.z;
      const alpha = Math.min(0.92, proximity * 0.95);
      ctx.strokeStyle = `rgba(${s.hue}, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 0.7 + proximity * (1.8 + state.warpBoost * 1.2);
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(sx, sy);
      ctx.stroke();
    }
  }

  function updateSmoothVariables() {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - (globalThis.innerHeight || 800));
    const rawY = globalThis.scrollY || 0;
    const rawDelta = Math.abs(rawY - state.lastRawY);
    state.lastRawY = rawY;

    state.scrollTarget = Math.min(1, Math.max(0, rawY / maxScroll));
    state.scrollLerp += (state.scrollTarget - state.scrollLerp) * 0.085;
    state.velLerp += (Math.min(1, rawDelta / 65) - state.velLerp) * 0.12;
    state.mxLerp += (state.mxTarget - state.mxLerp) * 0.065;
    state.myLerp += (state.myTarget - state.myLerp) * 0.065;
    state.warpBoost *= 0.965;
    state.bloomBoost *= 0.975;

    const root = document.documentElement.style;
    root.setProperty('--nw-lerp-mx', (state.mxLerp - 0.5).toFixed(4));
    root.setProperty('--nw-lerp-my', (state.myLerp - 0.5).toFixed(4));
    root.setProperty('--nw-lerp-scroll', state.scrollLerp.toFixed(4));
  }

  function initAstralCanvas() {
    if (reduced || document.getElementById('nwAstralCanvas')) return;
    const canvas = document.createElement('canvas');
    canvas.id = 'nwAstralCanvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = globalThis.innerWidth || 1200;
    let h = globalThis.innerHeight || 800;
    const stars = buildStarField(140);

    const resize = () => {
      const dpr = Math.min(1.75, globalThis.devicePixelRatio || 1);
      w = globalThis.innerWidth || 1200;
      h = globalThis.innerHeight || 800;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    globalThis.addEventListener('resize', resize, { passive: true });

    let t = 0;
    const frame = () => {
      updateSmoothVariables();
      if (!isMotionSuppressed()) {
        t += 0.016;
        ctx.clearRect(0, 0, w, h);

        const cx = w * (0.5 + (state.mxLerp - 0.5) * 0.18);
        const cy = h * (0.48 + (state.myLerp - 0.5) * 0.14);
        const speed = 0.0024 + state.velLerp * 0.022 + state.warpBoost * 0.038;

        if (state.bloomBoost > 0.02) {
          const rad = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(w, h) * 0.45);
          rad.addColorStop(0, `rgba(251, 191, 36, ${(state.bloomBoost * 0.24).toFixed(3)})`);
          rad.addColorStop(0.5, `rgba(56, 189, 248, ${(state.bloomBoost * 0.10).toFixed(3)})`);
          rad.addColorStop(1, 'transparent');
          ctx.fillStyle = rad;
          ctx.fillRect(0, 0, w, h);
        }

        drawSilkRibbons(ctx, w, h, t, state.scrollLerp, state.bloomBoost);
        drawStarStream(ctx, stars, w, h, cx, cy, speed);
        drawVolumetricRings(ctx, cx, cy, Math.max(w, h));
      }
      globalThis.requestAnimationFrame(frame);
    };
    globalThis.requestAnimationFrame(frame);
  }

  function triggerCausticSweep() {
    const candidates = ['#nwOrbitalStage', '#nwQuantumBrainstorm', '#morningReportShowcase', '#nwCymaticsCard'];
    const vh = globalThis.innerHeight || 800;
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > vh) continue;
      const beam = document.createElement('span');
      beam.className = 'nw-caustic-beam';
      el.append(beam);
      setTimeout(() => { beam.remove(); }, 1750);
      return;
    }
  }

  function triggerSingleFlapPulse() {
    const tiles = [...document.querySelectorAll('#nwSplitFlapStrip .nw-flap-unit')];
    if (tiles.length === 0) return;
    const tile = tiles[state.phaseIdx % tiles.length];
    tile.classList.remove('is-flipping');
    globalThis.requestAnimationFrame(() => { tile.classList.add('is-flipping'); });
  }

  function emitHorizonRing(col) {
    state.rings.push({ r: 18, speed: 5.2, alpha: 0.62, col: col || '56, 189, 248' });
  }

  function triggerHyperWarp() {
    state.warpBoost = 1.25;
    state.bloomBoost = 1;
    emitHorizonRing('56, 189, 248');
    setTimeout(() => { emitHorizonRing('52, 211, 153'); }, 220);
    setTimeout(() => { emitHorizonRing('251, 191, 36'); }, 460);
    triggerCausticSweep();
    document.body.classList.add('nw-warp-flash');
    setTimeout(() => { document.body.classList.remove('nw-warp-flash'); }, 3200);
    playWarpChord();
    setDirectorLabel('HYPER-WARP IGNITION');
  }

  function setDirectorLabel(text) {
    const el = document.getElementById('nwDirectorPhase');
    if (el) el.textContent = text;
  }

  function runAutonomousChoreographyStep() {
    if (!state.autopilot || isMotionSuppressed()) return;
    const idleMs = Date.now() - state.lastInputTs;
    if (idleMs < 9000) return;

    const step = state.phaseIdx % 4;
    state.phaseIdx += 1;
    if (step === 0) {
      setDirectorLabel('CAUSTIC SWEEP');
      triggerCausticSweep();
      return;
    }
    if (step === 1) {
      setDirectorLabel('TELEMETRY FLIP');
      triggerSingleFlapPulse();
      emitHorizonRing('52, 211, 153');
      return;
    }
    if (step === 2) {
      setDirectorLabel('MERKLE HORIZON');
      emitHorizonRing('56, 189, 248');
      return;
    }
    setDirectorLabel('DAWN SOLAR BLOOM');
    state.bloomBoost = 0.85;
    emitHorizonRing('251, 191, 36');
  }

  function attachPrismaticHalos() {
    const flagshipIds = ['nwOrbitalStage', 'nwQuantumBrainstorm', 'morningReportShowcase'];
    for (const id of flagshipIds) {
      const el = document.getElementById(id);
      if (!el || el.querySelector('.nw-prism-ring')) continue;
      el.classList.add('nw-prism-shell', 'nw-astral-breathe');
      const ring = document.createElement('span');
      ring.className = 'nw-prism-ring';
      ring.setAttribute('aria-hidden', 'true');
      el.prepend(ring);
    }
  }

  function mountDirectorControls() {
    if (!document.getElementById('nwDirectorBadge')) {
      const badge = document.createElement('div');
      badge.id = 'nwDirectorBadge';
      badge.setAttribute('role', 'region');
      badge.setAttribute('aria-label', 'Autonomous Visual Director');

      const dot = document.createElement('span');
      dot.className = 'nw-director-dot';
      const phase = document.createElement('span');
      phase.id = 'nwDirectorPhase';
      phase.textContent = state.autopilot ? 'AUTOPILOT · ORBIT' : 'AUTOPILOT · PAUSED';

      const autoBtn = document.createElement('button');
      autoBtn.type = 'button';
      autoBtn.id = 'nwAutopilotBtn';
      autoBtn.className = 'nw-dir-btn';
      autoBtn.textContent = state.autopilot ? 'PAUSE' : 'RESUME';
      autoBtn.addEventListener('click', () => {
        state.autopilot = !state.autopilot;
        badge.classList.toggle('is-paused', !state.autopilot);
        autoBtn.textContent = state.autopilot ? 'PAUSE' : 'RESUME';
        setDirectorLabel(state.autopilot ? 'AUTOPILOT · ORBIT' : 'AUTOPILOT · PAUSED');
      });

      const warpBtn = document.createElement('button');
      warpBtn.type = 'button';
      warpBtn.id = 'nwWarpIgnitionBtn';
      warpBtn.className = 'nw-dir-btn';
      warpBtn.title = 'Trigger 3.6s Hyper-Warp Dawn Ignition (Alt+W)';
      warpBtn.textContent = 'WARP';
      warpBtn.addEventListener('click', triggerHyperWarp);

      badge.append(dot, phase, autoBtn, warpBtn);
      document.body.append(badge);
    }

    const markActive = () => { state.lastInputTs = Date.now(); };
    globalThis.addEventListener('pointerdown', markActive, { passive: true });
    globalThis.addEventListener('keydown', (ev) => {
      markActive();
      if (ev.altKey && ev.key.toLowerCase() === 'w') {
        ev.preventDefault();
        triggerHyperWarp();
      }
    });
    globalThis.addEventListener('pointermove', (ev) => {
      state.mxTarget = ev.clientX / Math.max(1, globalThis.innerWidth || 1200);
      state.myTarget = ev.clientY / Math.max(1, globalThis.innerHeight || 800);
    }, { passive: true });

    setInterval(runAutonomousChoreographyStep, 7500);
    setTimeout(() => {
      if (state.autopilot && !isMotionSuppressed()) {
        state.bloomBoost = 0.72;
        emitHorizonRing('56, 189, 248');
        triggerCausticSweep();
      }
    }, 1100);
  }

  initAstralCanvas();
  attachPrismaticHalos();
  mountDirectorControls();
})();