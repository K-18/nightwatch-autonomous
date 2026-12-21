/* NightWatch Autonomous — Quantum Architecture Brainstorm Canvas, FPS/GPU Guard & Judge Demo Presets */
(function initQuantumObservatoryDeck() {
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const STORAGE_KEY = 'nw_quantum_brainstorm_ideas_v1';

  const CORE_NODES = [
    {
      id: 'omega',
      tag: 'KERNEL',
      title: 'OMEGA v1.5.0',
      stat: 'Crash-Resume + 3-Ch Memory',
      file: 'src/omega-crew/state-authority.js',
      invariant: 'Atomic checkpoints + tool journal refusal prevent duplicate side-effect replay after SIGKILL.',
      hz: 329.63,
      rx: 0.08,
      ry: 0.14
    },
    {
      id: 'tirion',
      tag: 'SANDBOX',
      title: 'TIRION VORTEX',
      stat: 'Worktree + Secrets + Anti-Cheat',
      file: 'src/omega-crew/tirion-bridge.js',
      invariant: 'Runs isolated git worktree repairs with test-seal tamper detection and zero secret leaks.',
      hz: 392,
      rx: 0.39,
      ry: 0.1
    },
    {
      id: 'sonar',
      tag: 'QUALITY',
      title: 'SONARCLOUD A/A/A',
      stat: '0 Issues · 0 Hotspots · SARIF',
      file: 'docs/SONARCLOUD_LIVE_PROOF.json',
      invariant: 'Live Quality Gate enforcement with SHA-256 receipt parity and <3% new-code duplication.',
      hz: 493.88,
      rx: 0.7,
      ry: 0.14
    },
    {
      id: 'guard',
      tag: 'SECURITY',
      title: 'SHIFT GUARD',
      stat: '4/4 Unseeded Vectors Killed',
      file: 'src/shift-guard.js',
      invariant: 'POSIX normalization + case-folding + finite positive line budgets block path & budget bypasses.',
      hz: 440,
      rx: 0.12,
      ry: 0.62
    },
    {
      id: 'merkle',
      tag: 'CRYPTO',
      title: 'MERKLE SEALER',
      stat: '35-Leaf SHA-256 Proof Tree',
      file: 'src/omega-crew/merkle-proof.js',
      invariant: 'Every shift log, sponsor receipt, and checkpoint hashes into an immutable browser-verifiable root.',
      hz: 587.33,
      rx: 0.42,
      ry: 0.66
    },
    {
      id: 'observatory',
      tag: 'SURFACE',
      title: 'OBSERVATORY API',
      stat: '9 Live Routes · 5 Connectors',
      file: 'src/dashboard.js',
      invariant: 'Serves /, /morning, /assets/*, live tri-engine receipts, and 6-tab Morning Broadsheet parity.',
      hz: 659.25,
      rx: 0.72,
      ry: 0.62
    }
  ];

  const BUS_EDGES = [
    ['omega', 'tirion'],
    ['tirion', 'sonar'],
    ['omega', 'guard'],
    ['guard', 'merkle'],
    ['sonar', 'merkle'],
    ['merkle', 'observatory'],
    ['tirion', 'observatory']
  ];

  const state = {
    gpuMode: reduced ? 'eco' : 'balanced',
    activePreset: 'cinema',
    selectedNodeId: 'omega',
    nodes: new Map(),
    ideas: [],
    dragTarget: null,
    dragOffX: 0,
    dragOffY: 0,
    faultActive: false,
    audioCtx: null,
    liveMeta: {
      surface: 'GitHub Pages / Preview',
      leaves: '35',
      gate: 'OK (A/A/A)',
      routes: 'Shared /assets + JSON'
    }
  };

  function createSvg(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function playQuantumNote(freq, duration, pan, type) {
    const sfxBtn = document.getElementById('nwSfxToggleBtn');
    if (sfxBtn?.getAttribute('aria-pressed') === 'false') return;
    try {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) return;
      if (!state.audioCtx) state.audioCtx = new Ctor();
      const ctx = state.audioCtx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => null);
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.exponentialRampToValueAtTime(0.036, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + duration);
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-0.85, Math.min(0.85, Number(pan || 0))), now);
        osc.connect(gain);
        gain.connect(panner);
        panner.connect(ctx.destination);
      } else {
        osc.connect(gain);
        gain.connect(ctx.destination);
      }
      osc.start(now);
      osc.stop(now + duration + 0.025);
    } catch {
      return;
    }
  }

  function applyGpuMode(mode) {
    state.gpuMode = mode;
    document.body.classList.toggle('nw-eco-gpu', mode === 'eco');
    const btn = document.getElementById('nwGpuModeBtn');
    if (btn) btn.textContent = `GPU: ${mode.toUpperCase()}`;
  }

  function setPalette(name) {
    if (name === 'dawn') document.body.removeAttribute('data-nw-palette');
    else document.body.setAttribute('data-nw-palette', name);
    for (const b of document.querySelectorAll('.nw-theme-btn')) {
      b.setAttribute('aria-pressed', String(b.dataset.palette === name));
    }
  }

  function applyJudgePreset(presetId, buttons) {
    state.activePreset = presetId;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.preset === presetId));

    const stageBtn = document.getElementById('nwStageModeBtn');
    const xrayBtn = document.getElementById('nwXrayToggleBtn');

    document.body.classList.remove('nw-stage-projector', 'nw-calm-motion', 'nw-xray-mode');
    if (stageBtn) stageBtn.setAttribute('aria-pressed', 'false');
    if (xrayBtn) xrayBtn.setAttribute('aria-pressed', 'false');

    if (presetId === 'cinema') {
      applyGpuMode('turbo');
      setPalette('aurora');
      playQuantumNote(523.25, 0.25, -0.3, 'sine');
      setTimeout(() => { playQuantumNote(783.99, 0.3, 0.3, 'triangle'); }, 80);
      return;
    }
    if (presetId === 'auditor') {
      applyGpuMode('balanced');
      setPalette('dawn');
      if (xrayBtn && xrayBtn.getAttribute('aria-pressed') !== 'true') xrayBtn.click();
      playQuantumNote(659.25, 0.18, 0, 'triangle');
      return;
    }
    if (presetId === 'stage') {
      applyGpuMode('eco');
      if (stageBtn && stageBtn.getAttribute('aria-pressed') !== 'true') stageBtn.click();
      else document.body.classList.add('nw-stage-projector');
      playQuantumNote(880, 0.2, 0, 'sine');
      return;
    }
    applyGpuMode('eco');
    setPalette('broadsheet');
    document.body.classList.add('nw-calm-motion');
    const cafeBtn = document.querySelector('[data-acoustic-preset="cafe"]');
    cafeBtn?.click();
    playQuantumNote(392, 0.28, 0, 'sine');
  }

  function mountJudgeCommandBarAndFpsGuard() {
    if (document.getElementById('nwJudgeCommandBar')) return;
    const bar = document.createElement('div');
    bar.id = 'nwJudgeCommandBar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Judge Demo Presets and Performance Guard');

    const presets = [
      { id: 'cinema', label: 'CINEMA' },
      { id: 'auditor', label: 'AUDITOR' },
      { id: 'stage', label: 'STAGE' },
      { id: 'zen', label: 'ZEN' }
    ];
    const buttons = [];
    for (const p of presets) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nw-preset-btn';
      b.dataset.preset = p.id;
      b.setAttribute('aria-pressed', String(p.id === state.activePreset));
      b.textContent = p.label;
      b.addEventListener('click', () => { applyJudgePreset(p.id, buttons); });
      buttons.push(b);
      bar.append(b);
    }

    const div = document.createElement('span');
    div.className = 'nw-perf-divider';

    const fpsBadge = document.createElement('span');
    fpsBadge.id = 'nwFpsBadge';
    fpsBadge.textContent = '60 FPS';

    const gpuBtn = document.createElement('button');
    gpuBtn.type = 'button';
    gpuBtn.id = 'nwGpuModeBtn';
    gpuBtn.className = 'nw-preset-btn';
    gpuBtn.textContent = `GPU: ${state.gpuMode.toUpperCase()}`;
    gpuBtn.addEventListener('click', () => {
      const order = ['turbo', 'balanced', 'eco'];
      const next = order[(order.indexOf(state.gpuMode) + 1) % order.length];
      applyGpuMode(next);
      playQuantumNote(next === 'eco' ? 392 : 659.25, 0.14, 0, 'triangle');
    });

    bar.append(div, fpsBadge, gpuBtn);
    document.body.append(bar);
    startFpsMonitor(fpsBadge);
  }

  function startFpsMonitor(badge) {
    let lastTs = performance.now();
    let emaMs = 16.7;
    let lowStreak = 0;
    let frameCount = 0;

    const sample = (now) => {
      const dt = Math.min(120, Math.max(4, now - lastTs));
      lastTs = now;
      emaMs = emaMs * 0.9 + dt * 0.1;
      frameCount += 1;

      if (frameCount % 20 === 0) {
        const fps = Math.min(120, Math.round(1000 / Math.max(1, emaMs)));
        badge.textContent = `${fps} FPS · ${Math.round(emaMs)}ms`;
        badge.classList.toggle('is-warn', fps < 45 && state.gpuMode !== 'eco');
        badge.classList.toggle('is-eco', state.gpuMode === 'eco');

        if (fps < 40 && state.gpuMode === 'balanced') {
          lowStreak += 1;
          if (lowStreak >= 4) applyGpuMode('eco');
        } else {
          lowStreak = 0;
        }
      }
      globalThis.requestAnimationFrame(sample);
    };
    globalThis.requestAnimationFrame(sample);
  }

  function getNodeCenter(nodeEl, stageRect) {
    const r = nodeEl.getBoundingClientRect();
    return {
      x: r.left - stageRect.left + r.width * 0.5,
      y: r.top - stageRect.top + r.height * 0.5
    };
  }

  function redrawBuses() {
    const stage = document.getElementById('nwQbStage');
    const svg = document.getElementById('nwQbBusSvg');
    if (!stage || !svg) return;
    const sr = stage.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${Math.max(300, sr.width).toFixed(0)} ${Math.max(320, sr.height).toFixed(0)}`);
    svg.textContent = '';

    for (const [fromId, toId] of BUS_EDGES) {
      const aEl = state.nodes.get(fromId)?.el;
      const bEl = state.nodes.get(toId)?.el;
      if (!aEl || !bEl) continue;
      const a = getNodeCenter(aEl, sr);
      const b = getNodeCenter(bEl, sr);
      const mx = (a.x + b.x) * 0.5;
      const isFaultWire = state.faultActive && (fromId === 'guard' || toId === 'guard');
      const path = createSvg('path', {
        d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${mx.toFixed(1)} ${a.y.toFixed(1)}, ${mx.toFixed(1)} ${b.y.toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
        class: isFaultWire ? 'nw-qb-wire is-fault' : 'nw-qb-wire',
        'data-edge': `${fromId}-${toId}`
      });
      svg.append(path);
    }

    for (const idea of state.ideas) {
      const aEl = idea.el;
      const bEl = state.nodes.get(idea.anchorId)?.el;
      if (!aEl || !bEl) continue;
      const a = getNodeCenter(aEl, sr);
      const b = getNodeCenter(bEl, sr);
      const path = createSvg('path', {
        d: `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${((a.x + b.x) * 0.5).toFixed(1)} ${(Math.min(a.y, b.y) - 26).toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`,
        class: 'nw-qb-wire is-idea'
      });
      svg.append(path);
    }
  }

  function renderInspector(nodeSpec) {
    const box = document.getElementById('nwQbSpecBox');
    const liveList = document.getElementById('nwQbLiveList');
    if (box && nodeSpec) {
      box.textContent = '';
      const strong = document.createElement('strong');
      strong.textContent = `${nodeSpec.title} (${nodeSpec.file})`;
      const text = document.createElement('div');
      text.textContent = nodeSpec.invariant;
      box.append(strong, text);
    }
    if (liveList) {
      liveList.textContent = '';
      const rows = [
        ['Active Surface', state.liveMeta.surface],
        ['Merkle Bundle', `${state.liveMeta.leaves} Sealed Leaves`],
        ['SonarCloud Gate', state.liveMeta.gate],
        ['Asset Bus', state.liveMeta.routes]
      ];
      for (const [k, v] of rows) {
        const row = document.createElement('div');
        row.className = 'nw-qb-live-row';
        const lbl = document.createElement('span');
        lbl.textContent = k;
        const val = document.createElement('b');
        val.textContent = v;
        row.append(lbl, val);
        liveList.append(row);
      }
    }
  }

  function selectNode(nodeId) {
    state.selectedNodeId = nodeId;
    for (const [id, item] of state.nodes.entries()) {
      item.el.classList.toggle('is-selected', id === nodeId);
    }
    const spec = state.nodes.get(nodeId)?.spec;
    if (spec) {
      renderInspector(spec);
      playQuantumNote(spec.hz, 0.16, (spec.rx - 0.4) * 1.4, 'sine');
    }
  }

  function makeDraggable(el, stage) {
    el.addEventListener('pointerdown', (ev) => {
      if (ev.target?.tagName === 'INPUT') return;
      state.dragTarget = el;
      const r = el.getBoundingClientRect();
      state.dragOffX = ev.clientX - r.left;
      state.dragOffY = ev.clientY - r.top;
      el.setPointerCapture?.(ev.pointerId);
    });
    el.addEventListener('pointermove', (ev) => {
      if (state.dragTarget !== el) return;
      const sr = stage.getBoundingClientRect();
      const nx = Math.max(8, Math.min(sr.width - el.offsetWidth - 8, ev.clientX - sr.left - state.dragOffX));
      const ny = Math.max(8, Math.min(sr.height - el.offsetHeight - 8, ev.clientY - sr.top - state.dragOffY));
      el.style.left = `${nx.toFixed(0)}px`;
      el.style.top = `${ny.toFixed(0)}px`;
      redrawBuses();
    });
    el.addEventListener('pointerup', () => {
      if (state.dragTarget === el) {
        state.dragTarget = null;
        saveIdeas();
      }
    });
  }

  function layoutCoreNodes(stage) {
    const w = Math.max(540, stage.clientWidth || 680);
    const h = Math.max(350, stage.clientHeight || 360);
    for (const spec of CORE_NODES) {
      const item = state.nodes.get(spec.id);
      if (!item) continue;
      item.el.style.left = `${Math.round(spec.rx * (w - 156) + 12)}px`;
      item.el.style.top = `${Math.round(spec.ry * (h - 90) + 14)}px`;
    }
    redrawBuses();
  }

  function runPacketSimulation() {
    const order = ['omega', 'tirion', 'sonar', 'guard', 'merkle', 'observatory'];
    order.forEach((id, idx) => {
      setTimeout(() => {
        const item = state.nodes.get(id);
        if (!item) return;
        item.el.classList.remove('is-hit');
        globalThis.requestAnimationFrame(() => { item.el.classList.add('is-hit'); });
        selectNode(id);
      }, idx * 240);
    });
  }

  function runFaultInjection() {
    state.faultActive = true;
    const guardEl = state.nodes.get('guard')?.el;
    const omegaEl = state.nodes.get('omega')?.el;
    guardEl?.classList.add('is-faulted');
    redrawBuses();
    playQuantumNote(196, 0.3, -0.45, 'sawtooth');
    setTimeout(() => {
      omegaEl?.classList.add('is-hit');
      playQuantumNote(329.63, 0.25, 0, 'triangle');
    }, 420);
    setTimeout(() => {
      state.faultActive = false;
      guardEl?.classList.remove('is-faulted');
      omegaEl?.classList.remove('is-hit');
      redrawBuses();
      playQuantumNote(523.25, 0.34, 0.4, 'sine');
    }, 1500);
  }

  function saveIdeas() {
    const stage = document.getElementById('nwQbStage');
    if (!stage) return;
    const payload = state.ideas.map((item) => ({
      text: item.input.value,
      anchorId: item.anchorId,
      left: item.el.style.left,
      top: item.el.style.top
    }));
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      return;
    }
  }

  function addBrainstormIdea(stage, saved) {
    const idx = state.ideas.length + 1;
    const anchorId = saved?.anchorId || state.selectedNodeId || 'observatory';
    const el = document.createElement('div');
    el.className = 'nw-qb-node is-idea';
    el.style.left = saved?.left || `${Math.min(440, 16 + ((idx - 1) % 3) * 190)}px`;
    el.style.top = saved?.top || `${296 + Math.floor((idx - 1) / 3) * 66}px`;

    const top = document.createElement('div');
    top.className = 'nw-qb-node-top';
    top.style.color = '#fbbf24';
    const lbl = document.createElement('span');
    lbl.textContent = `IDEA #${idx} -> ${anchorId.toUpperCase()}`;
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.textContent = '×';
    rm.style.cssText = 'border:0;background:transparent;color:#fde68a;cursor:pointer;font-size:12px;padding:0 2px;';
    rm.addEventListener('click', () => {
      el.remove();
      state.ideas = state.ideas.filter((it) => it.el !== el);
      redrawBuses();
      saveIdeas();
    });
    top.append(lbl, rm);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'nw-qb-idea-input';
    input.value = saved?.text || 'New UI / Tech Concept...';
    input.setAttribute('aria-label', `Brainstorm idea ${idx}`);
    input.addEventListener('input', saveIdeas);

    el.append(top, input);
    stage.append(el);
    makeDraggable(el, stage);
    state.ideas.push({ el, input, anchorId });
    redrawBuses();
    if (!saved) {
      playQuantumNote(659.25 + idx * 35, 0.16, 0.25, 'triangle');
      input.focus();
      input.select();
      saveIdeas();
    }
  }

  function restoreSavedIdeas(stage) {
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(0, 8)) addBrainstormIdea(stage, item);
      }
    } catch {
      return;
    }
  }

  async function hydrateLiveObservatoryTelemetry() {
    const path = globalThis.location?.pathname || '/';
    const isLocalObs = path === '/' || path === '/morning';
    if (isLocalObs && globalThis.location?.port && globalThis.location.port !== '4173') {
      state.liveMeta.surface = path === '/morning' ? 'Local /morning Broadsheet' : 'Local Observatory API';
      state.liveMeta.routes = '/assets/* + /api/* LIVE';
    }
    try {
      const res = await fetch('./SHIFT_6H_MERKLE_SEAL.json', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data?.leafCount) state.liveMeta.leaves = String(data.leafCount);
      }
    } catch {
      // Optional on / or /morning where /api/morning-handover handles live metrics
    }
    try {
      const res = await fetch('/api/morning-handover', { cache: 'no-store' });
      if (res.ok) {
        state.liveMeta.surface = path === '/morning' ? 'Local /morning (API Live)' : 'Observatory v2 (API Live)';
        state.liveMeta.routes = 'HTTP 200 · /api/morning-handover';
      }
    } catch {
      // Static GitHub Pages mode
    }
    const spec = state.nodes.get(state.selectedNodeId)?.spec || CORE_NODES[0];
    renderInspector(spec);
  }

  function mountQuantumBrainstormBoard() {
    if (document.getElementById('nwQuantumBrainstorm')) return;

    const wrap = document.createElement('section');
    wrap.id = 'nwQuantumBrainstorm';
    wrap.setAttribute('aria-label', 'Quantum Architecture and Brainstorming Canvas');

    const head = document.createElement('div');
    head.className = 'nw-qb-header';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'nw-qb-title';
    const kicker = document.createElement('span');
    kicker.className = 'nw-qb-kicker';
    kicker.textContent = 'QUANTUM ARCHITECTURE GRAPH & BRAINSTORM STUDIO · DRAG NODES';
    const sub = document.createElement('span');
    sub.className = 'nw-qb-sub';
    sub.textContent = 'Live fiber-optic bus connecting Omega, Tirion, SonarCloud, Shift Guard, Merkle Sealer & Observatory';
    titleWrap.append(kicker, sub);

    const actions = document.createElement('div');
    actions.className = 'nw-qb-actions';
    const stage = document.createElement('div');
    stage.id = 'nwQbStage';

    const makeBtn = (label, cls, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls ? `nw-qb-btn ${cls}` : 'nw-qb-btn';
      b.textContent = label;
      b.addEventListener('click', fn);
      return b;
    };

    actions.append(
      makeBtn('Simulate Packet', 'is-emerald', runPacketSimulation),
      makeBtn('Inject Fault', 'is-crimson', runFaultInjection),
      makeBtn('+ Brainstorm Node', 'is-amber', () => { addBrainstormIdea(stage, null); }),
      makeBtn('Auto-Layout', '', () => { layoutCoreNodes(stage); })
    );
    head.append(titleWrap, actions);

    const workspace = document.createElement('div');
    workspace.className = 'nw-qb-workspace';

    const busSvg = createSvg('svg', { id: 'nwQbBusSvg', 'aria-hidden': 'true' });
    stage.append(busSvg);

    for (const spec of CORE_NODES) {
      const el = document.createElement('div');
      el.className = spec.id === 'omega' ? 'nw-qb-node is-selected' : 'nw-qb-node';
      const top = document.createElement('div');
      top.className = 'nw-qb-node-top';
      const tag = document.createElement('span');
      tag.textContent = spec.tag;
      const dot = document.createElement('span');
      dot.className = 'nw-qb-dot';
      top.append(tag, dot);

      const title = document.createElement('div');
      title.className = 'nw-qb-node-title';
      title.textContent = spec.title;
      const stat = document.createElement('div');
      stat.className = 'nw-qb-node-stat';
      stat.textContent = spec.stat;

      el.append(top, title, stat);
      el.addEventListener('click', () => { selectNode(spec.id); });
      makeDraggable(el, stage);
      stage.append(el);
      state.nodes.set(spec.id, { el, spec });
    }

    const inspector = document.createElement('aside');
    inspector.id = 'nwQbInspector';
    const inspHead = document.createElement('div');
    inspHead.className = 'nw-qb-insp-head';
    inspHead.textContent = 'LIVE TECHNICAL INSPECTOR';
    const specBox = document.createElement('div');
    specBox.id = 'nwQbSpecBox';
    specBox.className = 'nw-qb-insp-box';
    const liveList = document.createElement('div');
    liveList.id = 'nwQbLiveList';
    liveList.className = 'nw-qb-live-list';
    inspector.append(inspHead, specBox, liveList);

    workspace.append(stage, inspector);
    wrap.append(head, workspace);

    const anchor = document.getElementById('nwSynesthesiaDeck')
      || document.getElementById('nwImmersionDeck')
      || document.getElementById('nwOrbitalStage')
      || document.querySelector('main')
      || document.body;

    if (anchor?.id?.startsWith('nw') && anchor.parentElement) {
      anchor.parentElement.insertBefore(wrap, anchor.nextSibling);
    } else if (anchor) {
      anchor.prepend(wrap);
    } else {
      document.body.prepend(wrap);
    }

    layoutCoreNodes(stage);
    restoreSavedIdeas(stage);
    renderInspector(CORE_NODES[0]);
    hydrateLiveObservatoryTelemetry();
    globalThis.addEventListener('resize', () => { layoutCoreNodes(stage); }, { passive: true });
  }

  mountJudgeCommandBarAndFpsGuard();
  mountQuantumBrainstormBoard();
})();
