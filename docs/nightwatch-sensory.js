/* NW-FRAME-GOVERNOR-V1 */
(function initNwFrameGovernor() {
  if (typeof globalThis === 'undefined' || !globalThis.requestAnimationFrame || globalThis.__nwFrameGovernor) return;
  const nativeRaf = globalThis.requestAnimationFrame.bind(globalThis);
  let scrolling = false;
  let scrollTimer = null;
  let frameTick = 0;

  function markScroll() {
    scrolling = true;
    if (scrollTimer) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => { scrolling = false; }, 160);
  }
  globalThis.addEventListener('scroll', markScroll, { passive: true });

  function downscaleDecorativeCanvases() {
    const ids = ['nwHyperShaderCanvas', 'nwAstralCanvas', 'nwFireflyCanvas', 'nwWorkerCanvas'];
    for (const id of ids) {
      const el = document.getElementById(id);
      if (!el || el.dataset.nwScaled === '1') continue;
      if (el.width > 960) el.width = Math.round(el.width * 0.6);
      if (el.height > 540) el.height = Math.round(el.height * 0.6);
      el.dataset.nwScaled = '1';
    }
  }

  globalThis.requestAnimationFrame = function governedRaf(cb) {
    return nativeRaf((ts) => {
      if (document.hidden) return;
      frameTick = (frameTick + 1) % 60000;
      if (scrolling && (frameTick % 3 !== 0)) {
        nativeRaf((t2) => { if (!document.hidden) cb(t2); });
        return;
      }
      cb(ts);
    });
  };

  globalThis.__nwFrameGovernor = { version: 1, downscaleDecorativeCanvases };
  globalThis.addEventListener('load', () => setTimeout(downscaleDecorativeCanvases, 600));
})();

/* NightWatch Autonomous — Unified Scroll Motion, Surreal Visuals & Spatial Web Audio Engine */
(function initNightwatchSensorySuite() {
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const state = {
    sfxEnabled: true,
    padActive: false,
    calm: reduced,
    sonifying: false,
    ctx: null,
    master: null,
    analyser: null,
    convolver: null,
    wetGain: null,
    padNodes: null,
    cafeSrc: null,
    lastHoverTs: 0,
    seed: 2463534242
  };

  function nextUnit() {
    let x = state.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    state.seed = x >>> 0;
    return state.seed / 4294967295;
  }

  function safeStopNode(node) {
    try {
      node?.stop?.();
      return true;
    } catch {
      return false;
    }
  }

  function buildImpulseBuffer(ctx, seconds, decay) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i += 1) {
        data[i] = (nextUnit() * 2 - 1) * ((1 - i / len) ** decay) * 0.45;
      }
    }
    return buf;
  }

  function ensureAcousticBus() {
    if (!state.sfxEnabled && !state.padActive) return null;
    try {
      const AudioCtor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioCtor) return null;
      if (!state.ctx) {
        const ctx = new AudioCtor();
        const master = ctx.createGain();
        master.gain.value = 0.88;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.82;

        const convolver = ctx.createConvolver();
        convolver.buffer = buildImpulseBuffer(ctx, 1.35, 2.6);

        const wetGain = ctx.createGain();
        wetGain.gain.value = 0.28;

        master.connect(analyser);
        master.connect(convolver);
        convolver.connect(wetGain);
        wetGain.connect(analyser);
        analyser.connect(ctx.destination);

        state.ctx = ctx;
        state.master = master;
        state.analyser = analyser;
        state.convolver = convolver;
        state.wetGain = wetGain;
      }
      if (state.ctx.state === 'suspended') state.ctx.resume().catch(() => null);
      return state.ctx;
    } catch {
      return null;
    }
  }

  const EMPTY_VOICE_CFG = {};
  function playSpatialVoice(freq, duration, opts) {
    const cfg = opts || EMPTY_VOICE_CFG;
    if (!state.sfxEnabled) return;
    const ctx = ensureAcousticBus();
    if (!ctx || !state.master) return;
    const now = ctx.currentTime + (cfg.delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = cfg.type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (cfg.endFreq) osc.frequency.exponentialRampToValueAtTime(cfg.endFreq, now + duration);

    const peak = cfg.volume || 0.05;
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.016);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + duration);

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      const clampedPan = Math.max(-0.85, Math.min(0.85, Number(cfg.pan || 0)));
      panner.pan.setValueAtTime(clampedPan, now);
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(state.master);
    } else {
      osc.connect(gain);
      gain.connect(state.master);
    }
    osc.start(now);
    osc.stop(now + duration + 0.025);
  }

  function playHoverTick() {
    const now = Date.now();
    if (now - state.lastHoverTs < 75) return;
    state.lastHoverTs = now;
    playSpatialVoice(980, 0.045, { type: 'triangle', endFreq: 1240, volume: 0.018 });
  }

  function playTabChime(idx) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const base = scale[idx % scale.length];
    const pan = ((idx % 6) / 5) * 0.8 - 0.4;
    playSpatialVoice(base, 0.24, { type: 'sine', pan, volume: 0.048 });
    playSpatialVoice(base * 1.5, 0.28, { type: 'triangle', delay: 0.05, pan: -pan * 0.5, volume: 0.024 });
  }

  function playCoffeePourAndStamp() {
    if (!state.sfxEnabled) return;
    const ctx = ensureAcousticBus();
    if (!ctx || !state.master) return;
    const sampleLen = Math.floor(ctx.sampleRate * 0.45);
    const buf = ctx.createBuffer(1, sampleLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sampleLen; i += 1) data[i] = (nextUnit() * 2 - 1) * 0.3;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1100, ctx.currentTime);
    bp.frequency.exponentialRampToValueAtTime(2400, ctx.currentTime + 0.42);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(0.042, ctx.currentTime + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.44);
    src.connect(bp);
    bp.connect(g);
    g.connect(state.master);
    src.start();

    playSpatialVoice(135, 0.18, { type: 'triangle', endFreq: 52, delay: 0.24, volume: 0.095 });
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    for (let i = 0; i < notes.length; i += 1) {
      playSpatialVoice(notes[i], 0.45, { type: 'sine', delay: 0.3 + i * 0.065, pan: (i - 2) * 0.25, volume: 0.038 });
    }
  }

  function playSliderDetent(cycleVal) {
    const n = Number(cycleVal) || 1;
    const pan = ((n - 1) / 24) * 1.2 - 0.6;
    if (n === 2) {
      playSpatialVoice(196, 0.24, { type: 'sawtooth', endFreq: 293.66, pan, volume: 0.034 });
      return;
    }
    playSpatialVoice(420 + n * 24, 0.055, { type: 'triangle', pan, volume: 0.026 });
  }

  function playCryptoLock(verified) {
    if (verified) {
      const notes = [440, 554.37, 659.25, 880];
      for (let i = 0; i < notes.length; i += 1) {
        playSpatialVoice(notes[i], 0.28, { type: 'sine', delay: i * 0.055, pan: (i - 1.5) * 0.3, volume: 0.042 });
      }
      return;
    }
    playSpatialVoice(210, 0.22, { type: 'sawtooth', endFreq: 98, pan: -0.35, volume: 0.06 });
    playSpatialVoice(164, 0.28, { type: 'square', endFreq: 76, delay: 0.09, pan: 0.35, volume: 0.045 });
    document.body.classList.remove('nw-tamper-glitch');
    globalThis.requestAnimationFrame(() => {
      document.body.classList.add('nw-tamper-glitch');
      setTimeout(() => { document.body.classList.remove('nw-tamper-glitch'); }, 480);
    });
  }

  function stopDawnPad() {
    if (!state.padNodes || !state.ctx) return;
    const { oscs, lfo, master } = state.padNodes;
    const now = state.ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(0.0001, now, 0.18);
    setTimeout(() => {
      for (const osc of oscs) safeStopNode(osc);
      safeStopNode(lfo);
    }, 450);
    state.padNodes = null;
  }

  function startDawnPad() {
    state.padActive = true;
    const ctx = ensureAcousticBus();
    if (!ctx || !state.master) return;
    stopDawnPad();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 540;
    filter.Q.value = 1.4;

    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.16;
    lfoGain.gain.value = 240;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0005, ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.024, ctx.currentTime + 1.4);

    const chord = [130.81, 196, 246.94, 293.66, 329.63];
    const oscs = chord.map((hz, i) => {
      const o = ctx.createOscillator();
      o.type = i % 2 === 0 ? 'sine' : 'triangle';
      o.frequency.value = hz + (i - 2) * 0.35;
      o.connect(filter);
      o.start();
      return o;
    });
    filter.connect(master);
    master.connect(state.master);
    lfo.start();
    state.padNodes = { oscs, lfo, master };
  }

  function stopCafeAmbience() {
    safeStopNode(state.cafeSrc);
    state.cafeSrc = null;
  }

  function startCafeAmbience(ctx) {
    stopCafeAmbience();
    const len = Math.floor(ctx.sampleRate * 2.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i += 1) {
      last = (last + 0.04 * (nextUnit() * 2 - 1)) / 1.04;
      data[i] = last * 1.8;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 680;
    const gain = ctx.createGain();
    gain.gain.value = 0.026;
    src.connect(lp);
    lp.connect(gain);
    gain.connect(state.master);
    src.start();
    state.cafeSrc = src;
  }

  function applyAcousticPreset(preset) {
    const ctx = ensureAcousticBus();
    if (!ctx || !state.convolver || !state.wetGain) return;
    stopCafeAmbience();
    if (preset === 'cathedral') {
      state.convolver.buffer = buildImpulseBuffer(ctx, 2.8, 1.9);
      state.wetGain.gain.value = 0.52;
      playSpatialVoice(523.25, 0.7, { type: 'sine', pan: -0.35, volume: 0.042 });
      playSpatialVoice(783.99, 0.85, { type: 'triangle', delay: 0.09, pan: 0.35, volume: 0.034 });
      return;
    }
    if (preset === 'cafe') {
      state.convolver.buffer = buildImpulseBuffer(ctx, 0.85, 3.2);
      state.wetGain.gain.value = 0.18;
      startCafeAmbience(ctx);
      playSpatialVoice(392, 0.35, { type: 'triangle', pan: 0, volume: 0.04 });
      return;
    }
    state.convolver.buffer = buildImpulseBuffer(ctx, 1.35, 2.6);
    state.wetGain.gain.value = 0.28;
    playSpatialVoice(659.25, 0.32, { type: 'sine', pan: 0, volume: 0.038 });
  }

  function createDockButton(id, label, pressed, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = id;
    btn.className = 'nw-dock-btn';
    btn.setAttribute('aria-pressed', String(pressed));
    btn.textContent = label;
    btn.addEventListener('click', () => { onClick(btn); });
    return btn;
  }

  function mountAuroraAndDock() {
    if (!document.getElementById('nwAuroraCurtain')) {
      const curtain = document.createElement('div');
      curtain.id = 'nwAuroraCurtain';
      curtain.setAttribute('aria-hidden', 'true');
      document.body.prepend(curtain);
    }
    if (document.getElementById('nwSensoryDock')) return;

    const dock = document.createElement('div');
    dock.id = 'nwSensoryDock';
    dock.setAttribute('role', 'region');
    dock.setAttribute('aria-label', 'NightWatch Audio and Motion Controls');

    const sfxBtn = createDockButton('nwSfxToggleBtn', 'SFX: ON', true, (btn) => {
      state.sfxEnabled = !state.sfxEnabled;
      btn.setAttribute('aria-pressed', String(state.sfxEnabled));
      btn.textContent = state.sfxEnabled ? 'SFX: ON' : 'SFX: MUTE';
      if (state.sfxEnabled) playTabChime(3);
    });

    const padBtn = createDockButton('nwPadToggleBtn', 'DAWN PAD: OFF', false, (btn) => {
      if (state.padActive) {
        state.padActive = false;
        stopDawnPad();
      } else {
        startDawnPad();
      }
      btn.setAttribute('aria-pressed', String(state.padActive));
      btn.textContent = state.padActive ? 'DAWN PAD: ON' : 'DAWN PAD: OFF';
    });

    const fxBtn = createDockButton('nwAuroraToggleBtn', state.calm ? 'FX: CALM' : 'FX: SURREAL', !state.calm, (btn) => {
      state.calm = !state.calm;
      document.body.classList.toggle('nw-calm-motion', state.calm);
      btn.setAttribute('aria-pressed', String(!state.calm));
      btn.textContent = state.calm ? 'FX: CALM' : 'FX: SURREAL';
      playTabChime(state.calm ? 0 : 4);
    });

    dock.append(sfxBtn, padBtn, fxBtn);
    document.body.append(dock);
  }

  function stepFirefly(f, mouse, w, h) {
    if (mouse.active) {
      const dx = mouse.x - f.x;
      const dy = mouse.y - f.y;
      const d = Math.hypot(dx, dy);
      if (d > 24 && d < 220) {
        f.vx += (dx / d) * 0.04 - (dy / d) * 0.025;
        f.vy += (dy / d) * 0.04 + (dx / d) * 0.025;
      }
    }
    f.vx *= 0.985;
    f.vy *= 0.985;
    f.x = (f.x + f.vx + w) % w;
    f.y = (f.y + f.vy + h) % h;
  }

  function initFireflySwarm() {
    if (document.getElementById('nwFireflyCanvas')) return;
    const canvas = document.createElement('canvas');
    canvas.id = 'nwFireflyCanvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = globalThis.innerWidth || 1200;
    let h = globalThis.innerHeight || 800;
    const mouse = { x: w * 0.5, y: h * 0.4, active: false };
    const flies = Array.from({ length: 24 }, (_, i) => ({
      x: nextUnit() * w,
      y: nextUnit() * h,
      vx: (nextUnit() - 0.5) * 0.7,
      vy: (nextUnit() - 0.5) * 0.7,
      size: 1.5 + nextUnit() * 2.2,
      phase: nextUnit() * Math.PI * 2,
      hue: i % 2 === 0 ? '251, 191, 36' : '74, 222, 128'
    }));

    const resize = () => {
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      w = globalThis.innerWidth || 1200;
      h = globalThis.innerHeight || 800;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    globalThis.addEventListener('resize', resize, { passive: true });
    globalThis.addEventListener('pointermove', (ev) => {
      mouse.x = ev.clientX;
      mouse.y = ev.clientY;
      mouse.active = true;
    }, { passive: true });

    let tick = 0;
    const render = () => {
      tick += 1;
      ctx.clearRect(0, 0, w, h);
      if (!state.calm) {
        for (const f of flies) {
          stepFirefly(f, mouse, w, h);
          const glow = 0.28 + 0.62 * (0.5 + 0.5 * Math.sin(tick * 0.045 + f.phase));
          const rad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.size * 5.2);
          rad.addColorStop(0, `rgba(${f.hue}, ${glow.toFixed(2)})`);
          rad.addColorStop(1, `rgba(${f.hue}, 0)`);
          ctx.fillStyle = rad;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.size * 5.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      globalThis.requestAnimationFrame(render);
    };
    globalThis.requestAnimationFrame(render);
  }

  function initScrollMotionDeck() {
    const ids = ['threeLayerOverview', 'morningReportShowcase', 'overnightRoiStrip', 'browserCryptoLab', 'triEngineIntegrationsHub', 'verify'];
    const sections = ids.map((id) => document.getElementById(id)).filter(Boolean);

    if (!document.getElementById('nwEditorialGrain')) {
      const grain = document.createElement('div');
      grain.id = 'nwEditorialGrain';
      grain.setAttribute('aria-hidden', 'true');
      document.body.append(grain);
    }
    if (!document.getElementById('nwScrollProgress')) {
      const bar = document.createElement('div');
      bar.id = 'nwScrollProgress';
      bar.setAttribute('aria-hidden', 'true');
      document.body.prepend(bar);
    }
    if (!document.getElementById('nwMotionHUD')) {
      const hud = document.createElement('div');
      hud.id = 'nwMotionHUD';
      hud.setAttribute('aria-hidden', 'true');
      const s1 = document.createElement('span');
      s1.textContent = 'SCENE';
      const strong = document.createElement('strong');
      strong.id = 'nwHudSection';
      strong.textContent = '01 · LAYERS';
      const pct = document.createElement('span');
      pct.id = 'nwHudPct';
      pct.textContent = '0%';
      hud.append(s1, strong, pct);
      document.body.append(hud);
    }

    const morningSec = document.getElementById('morningReportShowcase');
    if (morningSec && !morningSec.classList.contains('nw-ambient-layer')) {
      morningSec.classList.add('nw-ambient-layer', 'nw-blueprint-frame');
      const orbA = document.createElement('div');
      orbA.className = 'nw-ambient-orb nw-orb-a';
      const orbB = document.createElement('div');
      orbB.className = 'nw-ambient-orb nw-orb-b';
      morningSec.prepend(orbB, orbA);
    }

    for (const sec of sections) sec.classList.add('nw-reveal', 'nw-blueprint-frame');
    document.documentElement.classList.add('nw-motion-ready');
    observeSectionReveals(sections);
    bindScrollProgressSync(sections, morningSec);
  }

  function observeSectionReveals(sections) {
    if (reduced || typeof IntersectionObserver !== 'function') {
      for (const sec of sections) sec.classList.add('is-visible');
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });
    sections.forEach((sec, idx) => {
      sec.style.transitionDelay = `${Math.min(idx * 55, 220)}ms`;
      io.observe(sec);
    });
  }

  function bindScrollProgressSync(sections, morningSec) {
    const labels = {
      threeLayerOverview: '01 · LAYERS',
      morningReportShowcase: '02 · MORNING',
      overnightRoiStrip: '03 · ROI',
      browserCryptoLab: '04 · MERKLE',
      triEngineIntegrationsHub: '05 · TRI-ENGINE',
      verify: '06 · VERIFY'
    };
    let ticking = false;
    const syncScroll = () => {
      ticking = false;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - globalThis.innerHeight);
      const ratio = Math.min(1, Math.max(0, globalThis.scrollY / maxScroll));
      document.documentElement.style.setProperty('--nw-scroll', ratio.toFixed(4));
      const pctEl = document.getElementById('nwHudPct');
      if (pctEl) pctEl.textContent = `${Math.round(ratio * 100)}%`;

      if (morningSec && !reduced) {
        const rect = morningSec.getBoundingClientRect();
        const offset = Math.max(-28, Math.min(28, (globalThis.innerHeight * 0.5 - rect.top) * 0.06));
        morningSec.style.setProperty('--nw-parallax', `${offset.toFixed(1)}px`);
      }
      const hudSec = document.getElementById('nwHudSection');
      if (!hudSec) return;
      let active = '01 · LAYERS';
      for (const sec of sections) {
        if (sec.getBoundingClientRect().top <= globalThis.innerHeight * 0.45) {
          active = labels[sec.id] || active;
        }
      }
      hudSec.textContent = active;
    };
    globalThis.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        globalThis.requestAnimationFrame(syncScroll);
      }
    }, { passive: true });
    syncScroll();
  }

  function startSpectrumVisualizer(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const bins = new Uint8Array(32);
    let phase = 0;

    const draw = () => {
      phase += 0.08;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      let hasLive = false;
      if (state.analyser) {
        state.analyser.getByteFrequencyData(bins);
        for (let i = 0; i < 24; i += 1) {
          if (bins[i] > 4) { hasLive = true; break; }
        }
      }

      const barW = Math.max(3, Math.floor((w - 12) / 24) - 2);
      for (let i = 0; i < 24; i += 1) {
        const energy = hasLive ? bins[i] / 255 : 0.14 + 0.14 * Math.sin(phase + i * 0.45);
        const barH = Math.max(3, Math.floor(energy * (h - 6)));
        ctx.fillStyle = i < 12 ? '#22c55e' : '#f59e0b';
        ctx.fillRect(6 + i * (barW + 2), h - barH - 3, barW, barH);
      }
      globalThis.requestAnimationFrame(draw);
    };
    globalThis.requestAnimationFrame(draw);
  }

  function runShiftSonification(btn) {
    if (state.sonifying) return;
    state.sonifying = true;
    if (btn) btn.textContent = 'Sonifying 25 Cycles...';
    const scale = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880];
    const slider = document.getElementById('nwCycleSlider');

    for (let i = 1; i <= 25; i += 1) {
      setTimeout(() => {
        const pan = ((i - 1) / 24) * 1.4 - 0.7;
        if (slider) {
          slider.value = String(i);
          slider.dispatchEvent(new Event('input', { bubbles: false }));
        }
        if (i === 2) {
          playSpatialVoice(146.83, 0.38, { type: 'sawtooth', endFreq: 220, pan: -0.4, volume: 0.052 });
          playSpatialVoice(440, 0.42, { type: 'sine', delay: 0.08, pan: 0.4, volume: 0.045 });
        } else {
          const hz = scale[(i + 2) % scale.length] * (i > 16 ? 1.25 : 1);
          playSpatialVoice(hz, 0.24, { type: i % 3 === 0 ? 'triangle' : 'sine', pan, volume: 0.04 });
        }
        if (i === 25) finishSonification(btn);
      }, (i - 1) * 165);
    }
  }

  function finishSonification(btn) {
    const chord = [523.25, 659.25, 783.99, 987.77];
    for (let idx = 0; idx < chord.length; idx += 1) {
      playSpatialVoice(chord[idx], 0.75, { type: 'sine', delay: 0.08 + idx * 0.05, pan: (idx - 1.5) * 0.35, volume: 0.038 });
    }
    setTimeout(() => {
      state.sonifying = false;
      if (btn) btn.textContent = 'Hear 6h Shift (25 Cycles)';
    }, 550);
  }

  function buildEcgSvg() {
    const ecg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ecg.setAttribute('viewBox', '0 0 120 22');
    ecg.setAttribute('width', '96');
    ecg.setAttribute('height', '20');
    ecg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('class', 'nw-ecg-path');
    p.setAttribute('d', 'M0,12 L24,12 L32,3 L40,19 L48,12 L72,12 L80,5 L88,18 L96,12 L120,12');
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', '#22c55e');
    p.setAttribute('stroke-width', '1.8');
    ecg.append(p);
    return ecg;
  }

  function mountAcousticStudioBar() {
    if (document.getElementById('nwAcousticStrip')) return;
    const target = document.getElementById('nwMorningTabs') || document.body.firstElementChild;
    if (!target?.parentElement) return;

    const strip = document.createElement('div');
    strip.id = 'nwAcousticStrip';

    const left = document.createElement('div');
    left.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;';
    const title = document.createElement('span');
    title.style.cssText = 'font-family:var(--font-mono,monospace);font-size:11px;color:var(--green,#22c55e);font-weight:700;letter-spacing:0.06em;';
    title.textContent = 'ACOUSTIC TELEMETRY STUDIO';

    const sonifyBtn = document.createElement('button');
    sonifyBtn.type = 'button';
    sonifyBtn.id = 'nwSonifyShiftBtn';
    sonifyBtn.className = 'nw-ac-pill';
    sonifyBtn.textContent = 'Hear 6h Shift (25 Cycles)';
    sonifyBtn.addEventListener('click', () => { runShiftSonification(sonifyBtn); });
    left.append(title, buildEcgSvg(), sonifyBtn);

    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
    const presets = [
      { id: 'studio', label: 'STUDIO' },
      { id: 'cathedral', label: 'CATHEDRAL' },
      { id: 'cafe', label: 'LO-FI CAFE' }
    ];
    const presetButtons = [];
    for (const p of presets) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nw-ac-pill';
      b.dataset.acousticPreset = p.id;
      b.setAttribute('aria-pressed', String(p.id === 'studio'));
      b.textContent = p.label;
      b.addEventListener('click', () => {
        for (const other of presetButtons) {
          other.setAttribute('aria-pressed', String(other.dataset.acousticPreset === p.id));
        }
        applyAcousticPreset(p.id);
      });
      presetButtons.push(b);
      right.append(b);
    }

    const spec = document.createElement('canvas');
    spec.id = 'nwSpectrumCanvas';
    spec.width = 196;
    spec.height = 34;
    spec.setAttribute('aria-hidden', 'true');
    right.append(spec);

    strip.append(left, right);
    const drawer = document.createElement("details");
    drawer.id = "nwAcousticDrawer";
    drawer.style.cssText = "margin:6px 18px 0;padding:5px 12px;border-radius:8px;background:rgba(15,23,42,0.06);border:1px solid rgba(100,116,139,0.22);font-family:var(--font-mono,monospace);font-size:11px;";
    const summary = document.createElement("summary");
    summary.style.cssText = "cursor:pointer;display:flex;align-items:center;justify-content:space-between;color:#10b981;font-weight:700;letter-spacing:0.05em;list-style:none;";
    summary.textContent = "ACOUSTIC TELEMETRY STUDIO · 25-Cycle Shift Audio (Click to expand)";
    strip.style.marginTop = "8px";
    drawer.append(summary, strip);
    target.parentElement.insertBefore(drawer, target);
    startSpectrumVisualizer(spec);
  }

  function bindCardsAndInteractions() {
    const tiltSel = '#overnightRoiStrip > div > div, #triEngineIntegrationsHub > div > div, #browserCryptoLab > div > div';
    for (const card of document.querySelectorAll(tiltSel)) {
      card.classList.add('nw-tilt-card', 'nw-specular-card');
      card.addEventListener('pointermove', (ev) => {
        if (reduced) return;
        const r = card.getBoundingClientRect();
        const rx = ((ev.clientY - r.top) / r.height - 0.5) * -5;
        const ry = ((ev.clientX - r.left) / r.width - 0.5) * 6;
        card.style.transform = `perspective(700px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-2px)`;
      });
      card.addEventListener('pointerleave', () => { card.style.transform = ''; });
    }

    const magSel = '#nwPourCoffeeBtn, #nwPlayCastBtn, #nwBrowserVerifyBtn, #nwBrowserTamperBtn, .nw-mr-tab';
    for (const btn of document.querySelectorAll(magSel)) {
      btn.classList.add('nw-mag-btn');
      btn.addEventListener('pointerenter', playHoverTick);
      btn.addEventListener('pointermove', (ev) => {
        if (state.calm) return;
        const r = btn.getBoundingClientRect();
        const mx = ((ev.clientX - r.left) / r.width - 0.5) * 8;
        const my = ((ev.clientY - r.top) / r.height - 0.5) * 6;
        btn.style.transform = `translate3d(${mx.toFixed(1)}px, ${my.toFixed(1)}px, 0)`;
      });
      btn.addEventListener('pointerleave', () => { btn.style.transform = ''; });
    }

    document.querySelectorAll('.nw-mr-tab').forEach((btn, idx) => {
      btn.addEventListener('click', () => { playTabChime(idx); });
    });
    document.querySelectorAll('.nw-theme-btn').forEach((btn, idx) => {
      btn.addEventListener('click', () => { playTabChime(idx + 2); });
    });

    document.getElementById('nwPourCoffeeBtn')?.addEventListener('click', playCoffeePourAndStamp);
    const slider = document.getElementById('nwCycleSlider');
    slider?.addEventListener('input', () => { playSliderDetent(slider.value); });
    document.getElementById('nwBrowserVerifyBtn')?.addEventListener('click', () => { playCryptoLock(true); });
    document.getElementById('nwBrowserTamperBtn')?.addEventListener('click', () => { playCryptoLock(false); });

    globalThis.addEventListener('pointerdown', (ev) => {
      if (ev.target?.closest?.('#nwSensoryDock')) return;
      const w = globalThis.innerWidth || 1200;
      const h = globalThis.innerHeight || 800;
      const pan = (ev.clientX / w) * 1.4 - 0.7;
      playSpatialVoice(680 + (1 - ev.clientY / h) * 260, 0.32, { type: 'sine', pan, volume: 0.028 });
      if (state.calm) return;
      const echo = document.createElement('span');
      echo.className = 'nw-ripple-echo';
      echo.style.left = `${ev.clientX}px`;
      echo.style.top = `${ev.clientY}px`;
      document.body.append(echo);
      setTimeout(() => { echo.remove(); }, 980);
    }, { passive: true });
  }

  initScrollMotionDeck();
  mountAuroraAndDock();
  mountAcousticStudioBar();
  initFireflySwarm();
  bindCardsAndInteractions();
})();
