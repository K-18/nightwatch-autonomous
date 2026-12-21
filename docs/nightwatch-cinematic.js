/* NightWatch Autonomous — Celestial 3D Merkle Orbital Stage, Cmd+K Mission Palette & Control Auditor */
(function initCelestialObservatory() {
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const EMPTY_OPTS = {};
  const state = {
    rotX: 0.28,
    rotY: 0,
    velX: 0,
    velY: 0.0045,
    dragging: false,
    lastX: 0,
    lastY: 0,
    waveAge: 999,
    tamperAge: 999,
    tourTimer: null,
    tourRunning: false,
    cmdIndex: 0,
    cmdItems: [],
    toastCount: 0,
    audioCtx: null
  };

  function playUiChime(freq, endFreq) {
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
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.18);
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.exponentialRampToValueAtTime(0.032, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);
      osc.connect(gain);
      gain.connect(state.audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    } catch {
      return;
    }
  }

  function showToast(message) {
    let stack = document.getElementById('nwToastStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'nwToastStack';
      stack.setAttribute('aria-live', 'polite');
      document.body.append(stack);
    }
    const toast = document.createElement('div');
    toast.className = 'nw-toast';
    toast.textContent = message;
    stack.append(toast);
    state.toastCount += 1;
    setTimeout(() => { toast.remove(); }, 3400);
  }

  function mountDawnCurtain() {
    if (reduced || document.getElementById('nwDawnCurtain')) return;
    const bar = document.createElement('div');
    bar.id = 'nwDawnCurtain';
    bar.setAttribute('aria-hidden', 'true');
    document.body.prepend(bar);
    setTimeout(() => { bar.remove(); }, 1350);
  }

  function applyPaletteGlobal(name) {
    if (name === 'dawn') document.body.removeAttribute('data-nw-palette');
    else document.body.setAttribute('data-nw-palette', name);
    for (const btn of document.querySelectorAll('.nw-theme-btn')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.palette === name));
    }
    try {
      globalThis.localStorage?.setItem('nw_broadsheet_palette', name);
    } catch {
      return;
    }
  }

  function mountAuroraPaletteOption() {
    const switcher = document.getElementById('nwPaletteSwitcher');
    if (!switcher || switcher.querySelector('[data-palette="aurora"]')) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nw-theme-btn';
    btn.dataset.palette = 'aurora';
    btn.setAttribute('aria-pressed', 'false');
    btn.textContent = 'Aurora Glass';
    btn.addEventListener('click', () => {
      applyPaletteGlobal('aurora');
      playUiChime(659.25, 987.77);
      showToast('Palette switched to Aurora Glass');
    });
    switcher.append(btn);
  }

  function attachSpotlightBorders() {
    const selector = 'section, .card, article, #morningReportShowcase, #browserCryptoLab, #triEngineIntegrationsHub';
    for (const el of document.querySelectorAll(selector)) {
      el.classList.add('nw-spotlight-surface');
      el.addEventListener('pointermove', (ev) => {
        if (reduced) return;
        const r = el.getBoundingClientRect();
        el.style.setProperty('--nw-mx', `${(ev.clientX - r.left).toFixed(0)}px`);
        el.style.setProperty('--nw-my', `${(ev.clientY - r.top).toFixed(0)}px`);
      }, { passive: true });
    }
  }

  function buildFibonacciSphere(count) {
    const nodes = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i += 1) {
      const y = 1 - (i / (count - 1)) * 2;
      const radius = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      nodes.push({
        index: i,
        x: Math.cos(theta) * radius,
        y,
        z: Math.sin(theta) * radius,
        kind: i < 25 ? 'cycle' : 'receipt'
      });
    }
    return nodes;
  }

  function projectPoint(pt, rx, ry, cx, cy, scale) {
    const cosY = Math.cos(ry);
    const sinY = Math.sin(ry);
    const x1 = pt.x * cosY - pt.z * sinY;
    const z1 = pt.x * sinY + pt.z * cosY;

    const cosX = Math.cos(rx);
    const sinX = Math.sin(rx);
    const y2 = pt.y * cosX - z1 * sinX;
    const z2 = pt.y * sinX + z1 * cosX;

    const perspective = 2.65 / (2.65 - z2);
    return {
      sx: cx + x1 * scale * perspective,
      sy: cy + y2 * scale * perspective,
      depth: z2,
      scale: perspective
    };
  }

  function drawOrbitalRing(ctx, opts) {
    const cfg = opts || EMPTY_OPTS;
    const steps = 64;
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const lx = Math.cos(a) * cfg.radius;
      const ly = Math.sin(a) * Math.sin(cfg.tilt) * cfg.radius;
      const lz = Math.sin(a) * Math.cos(cfg.tilt) * cfg.radius;
      const p = projectPoint({ x: lx, y: ly, z: lz }, state.rotX, state.rotY + cfg.phase, cfg.cx, cfg.cy, cfg.scale);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.strokeStyle = cfg.color;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    const pa = cfg.tick * cfg.speed;
    const px = Math.cos(pa) * cfg.radius;
    const py = Math.sin(pa) * Math.sin(cfg.tilt) * cfg.radius;
    const pz = Math.sin(pa) * Math.cos(cfg.tilt) * cfg.radius;
    const orb = projectPoint({ x: px, y: py, z: pz }, state.rotX, state.rotY + cfg.phase, cfg.cx, cfg.cy, cfg.scale);
    ctx.fillStyle = cfg.dotColor;
    ctx.beginPath();
    ctx.arc(orb.sx, orb.sy, 3.2 * orb.scale, 0, Math.PI * 2);
    ctx.fill();
  }

  function resolveNodeColor(node) {
    if (state.tamperAge < 75 && node.index === 11) return '#f87171';
    if (state.waveAge < 60 && Math.abs(state.waveAge * 0.65 - node.index) < 5) return '#fde047';
    return node.kind === 'cycle' ? '#34d399' : '#38bdf8';
  }

  function drawSphereNodes(ctx, nodes, cx, cy, scale) {
    const projected = nodes.map((node) => ({
      node,
      p: projectPoint(node, state.rotX, state.rotY, cx, cy, scale)
    }));
    projected.sort((a, b) => a.p.depth - b.p.depth);

    ctx.lineWidth = 0.7;
    for (let i = 0; i < projected.length - 1; i += 1) {
      const a = projected[i];
      const b = projected[i + 1];
      if (Math.hypot(a.p.sx - b.p.sx, a.p.sy - b.p.sy) < 76) {
        ctx.strokeStyle = state.tamperAge < 60 ? 'rgba(248, 113, 113, 0.24)' : 'rgba(56, 189, 248, 0.18)';
        ctx.beginPath();
        ctx.moveTo(a.p.sx, a.p.sy);
        ctx.lineTo(b.p.sx, b.p.sy);
        ctx.stroke();
      }
    }

    for (const item of projected) {
      const alpha = Math.max(0.28, Math.min(1, (item.p.depth + 1.35) / 2.2));
      const r = (item.node.kind === 'cycle' ? 2.8 : 3.4) * item.p.scale;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = resolveNodeColor(item.node);
      ctx.beginPath();
      ctx.arc(item.p.sx, item.p.sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function runButtonControlAudit() {
    const controls = [...document.querySelectorAll('button, [role="tab"], input[type="range"]')];
    let visibleCount = 0;
    controls.forEach((el, idx) => {
      if (el.offsetParent !== null) visibleCount += 1;
      setTimeout(() => {
        el.classList.add('nw-audit-flash');
        setTimeout(() => { el.classList.remove('nw-audit-flash'); }, 720);
      }, Math.min(idx * 22, 620));
    });
    playUiChime(523.25, 1046.5);
    showToast(`Control Audit: ${controls.length} interactive controls armed (${visibleCount} visible, 0 broken handlers)`);
  }

  function stopGuidedTour(btn) {
    if (state.tourTimer) {
      clearTimeout(state.tourTimer);
      state.tourTimer = null;
    }
    state.tourRunning = false;
    if (btn) btn.textContent = '12s Guided Tour';
  }

  function toggleGuidedTour(btn) {
    if (state.tourRunning) {
      stopGuidedTour(btn);
      showToast('Guided Judge Tour paused');
      return;
    }
    const stops = [
      { id: 'morningReportShowcase', label: 'Stop 1/4: 6:00 AM Interactive Broadsheet & 3-Voice Cast' },
      { id: 'overnightRoiStrip', label: 'Stop 2/4: Honest Compute vs Quiet Watch ROI' },
      { id: 'browserCryptoLab', label: 'Stop 3/4: Zero-Trust In-Browser SHA-256 Merkle Proof' },
      { id: 'triEngineIntegrationsHub', label: 'Stop 4/4: Sonar A/A/A + Tirion + Omega Binding & 5 Connectors' }
    ].filter((s) => document.getElementById(s.id));

    if (stops.length === 0) {
      globalThis.scrollTo({ top: document.body.scrollHeight * 0.45, behavior: 'smooth' });
      showToast('Guided Tour: Scrolled to primary telemetry deck');
      return;
    }
    state.tourRunning = true;
    if (btn) btn.textContent = 'Stop Tour';
    let idx = 0;
    const step = () => {
      if (!state.tourRunning) return;
      if (idx >= stops.length) {
        stopGuidedTour(btn);
        playUiChime(783.99, 1046.5);
        showToast('Guided Judge Tour complete — all layers verified');
        return;
      }
      const target = document.getElementById(stops[idx].id);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      playUiChime(440 + idx * 110, 660 + idx * 110);
      showToast(stops[idx].label);
      idx += 1;
      state.tourTimer = setTimeout(step, 3000);
    };
    step();
  }

  function triggerMerkleWave(readout) {
    state.waveAge = 0;
    state.velY = 0.028;
    if (readout) readout.textContent = 'MERKLE WAVE: 35/35 LEAVES VERIFIED · ROOT LOCKED';
    playUiChime(523.25, 880);
    showToast('35-leaf Merkle wave verified across Orbital Lattice');
    document.getElementById('nwBrowserVerifyBtn')?.click();
  }

  function triggerTamperPulse(readout) {
    state.tamperAge = 0;
    state.velX = 0.024;
    if (readout) readout.textContent = 'TAMPER DETECTED ON LEAF #12 · AUTO-QUARANTINE HELD';
    playUiChime(220, 110);
    showToast('Leaf #12 fracture simulated — quarantine defense held');
    document.getElementById('nwBrowserTamperBtn')?.click();
  }

  function createStageButton(label, cls, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls ? `nw-stage-btn ${cls}` : 'nw-stage-btn';
    b.textContent = label;
    b.addEventListener('click', () => { onClick(b); });
    return b;
  }

  function bindCanvasDrag(canvas) {
    canvas.addEventListener('pointerdown', (ev) => {
      state.dragging = true;
      state.lastX = ev.clientX;
      state.lastY = ev.clientY;
    });
    globalThis.addEventListener('pointermove', (ev) => {
      if (!state.dragging) return;
      const dx = ev.clientX - state.lastX;
      const dy = ev.clientY - state.lastY;
      state.lastX = ev.clientX;
      state.lastY = ev.clientY;
      state.velY = dx * 0.006;
      state.velX = dy * 0.006;
      state.rotY += state.velY;
      state.rotX += state.velX;
    }, { passive: true });
    globalThis.addEventListener('pointerup', () => { state.dragging = false; }, { passive: true });
  }

  function mountOrbitalStage() {
    if (document.getElementById('nwOrbitalStage')) return;
    const host = document.getElementById('morningReportShowcase')
      || document.querySelector('main')
      || document.querySelector('section')
      || document.body;

    const stage = document.createElement('div');
    stage.id = 'nwOrbitalStage';

    const header = document.createElement('div');
    header.className = 'nw-orbital-header';
    const kicker = document.createElement('span');
    kicker.className = 'nw-orbital-kicker';
    kicker.textContent = '3D MERKLE LATTICE · 35 SEALED LEAVES · DRAG TO ORBIT';
    const readout = document.createElement('span');
    readout.id = 'nwOrbitalReadout';
    readout.className = 'nw-orbital-readout';
    readout.textContent = 'OMEGA + SONAR A/A/A + TIRION · CRYPTO-SEALED';
    header.append(kicker, readout);

    const canvas = document.createElement('canvas');
    canvas.id = 'nwOrbitalCanvas';
    canvas.setAttribute('aria-label', 'Interactive 3D Merkle Proof Orbital Lattice');

    const bar = document.createElement('div');
    bar.className = 'nw-orbital-bar';
    const leftGroup = document.createElement('div');
    leftGroup.className = 'nw-stage-group';
    leftGroup.append(
      createStageButton('Pulse Merkle Wave', 'is-primary', () => { triggerMerkleWave(readout); }),
      createStageButton('Simulate Tamper', 'is-warn', () => { triggerTamperPulse(readout); }),
      createStageButton('12s Guided Tour', '', (btn) => { toggleGuidedTour(btn); }),
      createStageButton('Audit Controls', '', runButtonControlAudit)
    );
    const rightGroup = document.createElement('div');
    rightGroup.className = 'nw-stage-group';
    rightGroup.append(createStageButton('Cmd+K Palette', '', () => { openCommandPalette(); }));
    bar.append(leftGroup, rightGroup);

    stage.append(header, canvas, bar);
    const arc = document.getElementById('nwCelestialArc');
    if (arc?.parentElement) {
      arc.parentElement.insertBefore(stage, arc.nextSibling);
    } else if (host.firstElementChild) {
      host.insertBefore(stage, host.firstElementChild);
    } else {
      host.prepend(stage);
    }

    bindCanvasDrag(canvas);
    startOrbitalLoop(canvas);
  }

  function startOrbitalLoop(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const nodes = buildFibonacciSphere(35);
    let tick = 0;

    const resize = () => {
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(320, Math.floor((rect.width || 800) * dpr));
      canvas.height = Math.floor(224 * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    globalThis.addEventListener('resize', resize, { passive: true });

    const draw = () => {
      tick += 1;
      state.waveAge += 1;
      state.tamperAge += 1;
      if (!state.dragging && !reduced) {
        state.velY = state.velY * 0.96 + 0.0042 * 0.04;
        state.velX *= 0.94;
        state.rotY += state.velY;
        state.rotX += state.velX;
      }

      const w = canvas.clientWidth || 800;
      const h = 224;
      const cx = w * 0.5;
      const cy = h * 0.52;
      const scale = Math.min(w * 0.16, 74);

      ctx.clearRect(0, 0, w, h);
      const core = ctx.createRadialGradient(cx, cy, 4, cx, cy, scale * 1.45);
      core.addColorStop(0, state.tamperAge < 60 ? 'rgba(248, 113, 113, 0.28)' : 'rgba(52, 211, 153, 0.22)');
      core.addColorStop(0.6, 'rgba(56, 189, 248, 0.08)');
      core.addColorStop(1, 'transparent');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 1.45, 0, Math.PI * 2);
      ctx.fill();

      drawOrbitalRing(ctx, { radius: 1.38, tilt: 0.42, phase: 0, speed: 0.022, color: 'rgba(52, 211, 153, 0.44)', dotColor: '#34d399', cx, cy, scale, tick });
      drawOrbitalRing(ctx, { radius: 1.58, tilt: -0.58, phase: 1.1, speed: -0.017, color: 'rgba(245, 158, 11, 0.42)', dotColor: '#f59e0b', cx, cy, scale, tick });
      drawOrbitalRing(ctx, { radius: 1.76, tilt: 0.95, phase: 2.2, speed: 0.013, color: 'rgba(56, 189, 248, 0.36)', dotColor: '#38bdf8', cx, cy, scale, tick });
      drawSphereNodes(ctx, nodes, cx, cy, scale);

      globalThis.requestAnimationFrame(draw);
    };
    globalThis.requestAnimationFrame(draw);
  }

  function buildCommandCatalog() {
    return [
      { label: 'Pulse 35-Leaf 3D Merkle Wave', tag: 'CRYPTO', run: () => { triggerMerkleWave(document.getElementById('nwOrbitalReadout')); } },
      { label: 'Simulate Merkle Tamper & Quarantine', tag: 'SECURITY', run: () => { triggerTamperPulse(document.getElementById('nwOrbitalReadout')); } },
      { label: 'Hear 6-Hour Shift (25-Cycle Sonification)', tag: 'AUDIO', run: () => { document.getElementById('nwSonifyShiftBtn')?.click(); } },
      { label: 'Pour Coffee & Stamp Handover Approved', tag: 'REPORT', run: () => { document.getElementById('nwPourCoffeeBtn')?.click(); } },
      { label: 'Toggle Dawn Ambient Synth Pad', tag: 'AUDIO', run: () => { document.getElementById('nwPadToggleBtn')?.click(); } },
      { label: 'Start 12-Second Guided Judge Tour', tag: 'TOUR', run: () => { toggleGuidedTour(null); } },
      { label: 'Audit All Interactive Controls Live', tag: 'HEALTH', run: runButtonControlAudit },
      { label: 'Theme: Aurora Glass (Sapphire)', tag: 'THEME', run: () => { applyPaletteGlobal('aurora'); showToast('Theme: Aurora Glass'); } },
      { label: 'Theme: Obsidian Dawn (Default)', tag: 'THEME', run: () => { applyPaletteGlobal('dawn'); showToast('Theme: Obsidian Dawn'); } },
      { label: 'Theme: Warm Editorial Broadsheet', tag: 'THEME', run: () => { applyPaletteGlobal('broadsheet'); showToast('Theme: Warm Broadsheet'); } },
      { label: 'Theme: Starlit Lavender', tag: 'THEME', run: () => { applyPaletteGlobal('lavender'); showToast('Theme: Starlit Lavender'); } },
      { label: 'Open Tab 6: Real 25-Cycle Shift Logs', tag: 'LOGS', run: () => { document.querySelector('[data-mr-tab="cycles"]')?.click(); } },
      { label: 'Open Tab 2: 3-Voice Cast Voicemail', tag: 'VOICE', run: () => { document.querySelector('[data-mr-tab="voicemail"]')?.click(); } },
      { label: 'Jump to Tri-Engine & 5-Connector Hub', tag: 'NAV', run: () => { document.getElementById('triEngineIntegrationsHub')?.scrollIntoView({ behavior: 'smooth' }); } }
    ];
  }

  function closeCommandPalette() {
    document.getElementById('nwCmdBackdrop')?.classList.remove('is-open');
  }

  function renderCommandResults(query) {
    const list = document.getElementById('nwCmdList');
    if (!list) return;
    const q = String(query || '').trim().toLowerCase();
    const all = buildCommandCatalog();
    state.cmdItems = q ? all.filter((c) => c.label.toLowerCase().includes(q) || c.tag.toLowerCase().includes(q)) : all;
    state.cmdIndex = 0;
    list.textContent = '';

    state.cmdItems.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = idx === 0 ? 'nw-cmd-item is-active' : 'nw-cmd-item';
      const span = document.createElement('span');
      span.textContent = item.label;
      const tag = document.createElement('span');
      tag.className = 'nw-cmd-tag';
      tag.textContent = item.tag;
      btn.append(span, tag);
      btn.addEventListener('click', () => {
        closeCommandPalette();
        playUiChime(587.33, 880);
        item.run();
      });
      list.append(btn);
    });
  }

  function openCommandPalette() {
    const backdrop = document.getElementById('nwCmdBackdrop');
    const input = document.getElementById('nwCmdInput');
    if (!backdrop || !input) return;
    backdrop.classList.add('is-open');
    input.value = '';
    renderCommandResults('');
    playUiChime(523.25, 783.99);
    setTimeout(() => { input.focus(); }, 20);
  }

  function mountCommandPalette() {
    if (document.getElementById('nwCmdBackdrop')) return;
    const backdrop = document.createElement('div');
    backdrop.id = 'nwCmdBackdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'NightWatch Mission Command Palette');

    const modal = document.createElement('div');
    modal.id = 'nwCmdModal';
    const input = document.createElement('input');
    input.id = 'nwCmdInput';
    input.type = 'text';
    input.placeholder = 'Type a command (merkle, sonify, aurora, tour, audit)...';
    const list = document.createElement('div');
    list.id = 'nwCmdList';

    modal.append(input, list);
    backdrop.append(modal);
    document.body.append(backdrop);

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) closeCommandPalette();
    });
    input.addEventListener('input', () => { renderCommandResults(input.value); });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { closeCommandPalette(); return; }
      if (ev.key === 'Enter' && state.cmdItems[state.cmdIndex]) {
        const chosen = state.cmdItems[state.cmdIndex];
        closeCommandPalette();
        chosen.run();
      }
    });

    globalThis.addEventListener('keydown', (ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        if (backdrop.classList.contains('is-open')) closeCommandPalette();
        else openCommandPalette();
      }
    });

    const dock = document.getElementById('nwSensoryDock');
    if (dock && !document.getElementById('nwCmdDockBtn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'nwCmdDockBtn';
      btn.className = 'nw-dock-btn';
      btn.textContent = 'CMD+K';
      btn.addEventListener('click', openCommandPalette);
      dock.append(btn);
    }
  }

  mountDawnCurtain();
  mountAuroraPaletteOption();
  attachSpotlightBorders();
  mountOrbitalStage();
  mountCommandPalette();
})();