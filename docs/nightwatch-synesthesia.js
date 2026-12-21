/* NightWatch Autonomous — Chladni Cymatics, 3D HRTF Spatial Audio, View Transitions & Agentic Trust Deck */
(function initSynesthesiaTrustDeck() {
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const EMPTY_CFG = {};

  const state = {
    seed: 429182735,
    audioCtx: null,
    modeM: 3,
    modeN: 5,
    cymaticColor: '#34d399',
    agitation: 0.35,
    autonomyLevel: 'guarded',
    scenarioKey: 'blast',
    stageMode: false,
    activeChapter: 0
  };

  function nextUnit() {
    let x = state.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    state.seed = x >>> 0;
    return state.seed / 4294967295;
  }

  function pulseHaptic(pattern) {
    if (reduced) return;
    try {
      globalThis.navigator?.vibrate?.(pattern);
    } catch {
      return;
    }
  }

  function runViewTransition(updateFn) {
    if (!reduced && typeof document.startViewTransition === 'function') {
      try {
        document.startViewTransition(updateFn);
        return;
      } catch {
        updateFn();
        return;
      }
    }
    updateFn();
  }

  function createSvg(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function setPannerCoords(panner, pos, now) {
    if (panner.positionX) {
      panner.positionX.setValueAtTime(pos.x, now);
      panner.positionY.setValueAtTime(pos.y, now);
      panner.positionZ.setValueAtTime(pos.z, now);
      return;
    }
    panner.setPosition?.(pos.x, pos.y, pos.z);
  }

  function playHrtfSpatialVoice(freq, duration, pos, opts) {
    const sfxBtn = document.getElementById('nwSfxToggleBtn');
    if (sfxBtn?.getAttribute('aria-pressed') === 'false') return;
    const cfg = opts || EMPTY_CFG;
    try {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) return;
      if (!state.audioCtx) state.audioCtx = new Ctor();
      const ctx = state.audioCtx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => null);

      const now = ctx.currentTime + (cfg.delay || 0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = cfg.type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (cfg.endFreq) osc.frequency.exponentialRampToValueAtTime(cfg.endFreq, now + duration);

      const peak = cfg.volume || 0.045;
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + duration);

      if (typeof ctx.createPanner === 'function') {
        const panner = ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = 1;
        setPannerCoords(panner, pos, now);
        osc.connect(gain);
        gain.connect(panner);
        panner.connect(ctx.destination);
      } else {
        osc.connect(gain);
        gain.connect(ctx.destination);
      }
      osc.start(now);
      osc.stop(now + duration + 0.03);
    } catch {
      return;
    }
  }

  function playOrbitingHrtfSweep(baseHz, dissonant) {
    const ratios = dissonant ? [1, 1.414, 1.06, 1.498] : [1, 1.25, 1.5, 2];
    for (let i = 0; i < ratios.length; i += 1) {
      const angle = (i / ratios.length) * Math.PI * 2;
      const pos = { x: Math.cos(angle) * 2.2, y: (i - 1.5) * 0.35, z: Math.sin(angle) * 2.2 };
      playHrtfSpatialVoice(baseHz * ratios[i], 0.44, pos, {
        type: dissonant ? 'sawtooth' : 'sine',
        delay: i * 0.085,
        volume: dissonant ? 0.028 : 0.04
      });
    }
  }

  function chladniField(x, y, m, n) {
    return Math.cos(m * Math.PI * x) * Math.cos(n * Math.PI * y)
      - Math.cos(n * Math.PI * x) * Math.cos(m * Math.PI * y);
  }

  function setCymaticMode(m, n, color, baseHz, dissonant) {
    state.modeM = m;
    state.modeN = n;
    state.cymaticColor = color;
    state.agitation = dissonant ? 1.55 : 0.95;
    const eq = document.getElementById('nwCymaticEq');
    if (eq) {
      const tag = dissonant ? 'DISSONANT GUARDRAIL' : 'CONSONANT HARMONIC';
      eq.textContent = `m=${m}, n=${n} · ${Math.round(baseHz)} Hz · ${tag}`;
    }
    playOrbitingHrtfSweep(baseHz, dissonant);
    pulseHaptic(dissonant ? [25, 30, 45] : 14);
  }

  function startChladniLoop(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particles = Array.from({ length: 520 }, () => ({
      x: nextUnit() * 1.92 - 0.96,
      y: nextUnit() * 1.92 - 0.96
    }));
    const eps = 0.016;

    const frame = () => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = 'rgba(5, 9, 18, 0.28)';
      ctx.fillRect(0, 0, w, h);

      if (!document.body.classList.contains('nw-calm-motion')) {
        state.agitation = Math.max(0.18, state.agitation * 0.975);
        const m = state.modeM;
        const n = state.modeN;
        ctx.fillStyle = state.cymaticColor;

        for (const p of particles) {
          const val = Math.abs(chladniField(p.x, p.y, m, n));
          const gx = Math.abs(chladniField(p.x + eps, p.y, m, n)) - val;
          const gy = Math.abs(chladniField(p.x, p.y + eps, m, n)) - val;
          const jitter = (0.008 + val * 0.055) * state.agitation;

          p.x -= gx * 0.38 - (nextUnit() - 0.5) * jitter;
          p.y -= gy * 0.38 - (nextUnit() - 0.5) * jitter;

          if (p.x < -0.98 || p.x > 0.98) p.x = nextUnit() * 1.9 - 0.95;
          if (p.y < -0.98 || p.y > 0.98) p.y = nextUnit() * 1.9 - 0.95;

          const sx = (p.x * 0.5 + 0.5) * w;
          const sy = (p.y * 0.5 + 0.5) * h;
          ctx.fillRect(sx, sy, 1.7, 1.7);
        }
      }
      globalThis.requestAnimationFrame(frame);
    };
    globalThis.requestAnimationFrame(frame);
  }

  function buildCymaticsCard() {
    const card = document.createElement('div');
    card.id = 'nwCymaticsCard';
    card.className = 'nw-syn-card';

    const head = document.createElement('div');
    head.className = 'nw-syn-head';
    const kicker = document.createElement('span');
    kicker.className = 'nw-syn-kicker';
    kicker.textContent = 'CHLADNI CYMATIC RESONANCE · 3D HRTF AUDIO';
    const badge = document.createElement('span');
    badge.className = 'nw-syn-badge';
    badge.textContent = '520 NODAL PARTICLES';
    head.append(kicker, badge);

    const layout = document.createElement('div');
    layout.className = 'nw-cymatic-layout';

    const canvas = document.createElement('canvas');
    canvas.id = 'nwChladniCanvas';
    canvas.width = 196;
    canvas.height = 196;
    canvas.title = 'Click to re-excite cymatic standing waves';
    canvas.addEventListener('click', () => {
      setCymaticMode(state.modeM, state.modeN, state.cymaticColor, 440, false);
    });

    const info = document.createElement('div');
    info.className = 'nw-cymatic-info';
    const eq = document.createElement('div');
    eq.id = 'nwCymaticEq';
    eq.className = 'nw-cymatic-eq';
    eq.textContent = 'm=3, n=5 · 432 Hz · CONSONANT HARMONIC';

    const desc = document.createElement('div');
    desc.className = 'nw-cymatic-desc';
    desc.textContent = 'Standing-wave sand geometry driven by NightWatch shift telemetry and 3D binaural HRTF chords.';

    const row = document.createElement('div');
    row.className = 'nw-btn-row';

    const presets = [
      { label: 'A/A/A SEAL', m: 3, n: 5, col: '#34d399', hz: 432, dis: false, cls: '' },
      { label: 'DAWN 6AM', m: 4, n: 7, col: '#fbbf24', hz: 528, dis: false, cls: 'is-amber' },
      { label: 'MERKLE 35', m: 2, n: 6, col: '#38bdf8', hz: 396, dis: false, cls: '' },
      { label: 'TAMPER ALERT', m: 5, n: 8, col: '#f87171', hz: 233, dis: true, cls: 'is-crimson' }
    ];
    for (const p of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = p.cls ? `nw-syn-btn ${p.cls}` : 'nw-syn-btn';
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        setCymaticMode(p.m, p.n, p.col, p.hz, p.dis);
      });
      row.append(btn);
    }

    info.append(eq, desc, row);
    layout.append(canvas, info);
    card.append(head, layout);
    startChladniLoop(canvas);
    return card;
  }

  function evaluateAutonomyPolicy(level, scenario) {
    const isProtected = scenario === 'workflow' || scenario === 'sonar';
    if (isProtected) {
      return {
        tone: 'is-block',
        verdict: 'HARD BLOCKED · ZERO-TRUST GUARDRAIL',
        reason: 'Protected governance paths (.github/workflows/, sonar-project.properties) are immutable under all autonomy levels; NightWatch fails closed and seals an audit trace.',
        cymatic: { m: 5, n: 8, col: '#f87171', hz: 220, dis: true }
      };
    }
    if (level === 'observe') {
      return {
        tone: 'is-pause',
        verdict: 'OBSERVE ONLY · DIAGNOSTIC REPORT',
        reason: 'Agent isolates root cause and drafts reproduction test in read-only sandbox; zero repository writes occur until morning review.',
        cymatic: { m: 2, n: 5, col: '#38bdf8', hz: 392, dis: false }
      };
    }
    if (level === 'draft') {
      return {
        tone: 'is-pause',
        verdict: 'DRAFT PR · AWAITING MORNING SIGN-OFF',
        reason: 'Patch verified in isolated git worktree with mutation-kill tests and opened as a draft PR queued for 6:00 AM Pour Coffee & Approve.',
        cymatic: { m: 4, n: 7, col: '#fbbf24', hz: 493.88, dis: false }
      };
    }
    return {
      tone: 'is-allow',
      verdict: 'AUTO-VERIFIED · MERKLE SEALED',
      reason: 'Within blast-radius budget (<=8 files, <=300 lines), passes SonarCloud A/A/A gate, 171/171 tests, and appends cryptographic proof leaf.',
      cymatic: { m: 3, n: 5, col: '#34d399', hz: 523.25, dis: false }
    };
  }

  function updateAutonomyReadout(box, levelBtns, scenBtns) {
    for (const b of levelBtns) b.setAttribute('aria-pressed', String(b.dataset.level === state.autonomyLevel));
    for (const b of scenBtns) b.setAttribute('aria-pressed', String(b.dataset.scenario === state.scenarioKey));
    const res = evaluateAutonomyPolicy(state.autonomyLevel, state.scenarioKey);

    runViewTransition(() => {
      box.textContent = '';
      const pill = document.createElement('span');
      pill.className = `nw-verdict-pill ${res.tone}`;
      pill.textContent = res.verdict;
      const body = document.createElement('div');
      body.textContent = res.reason;
      box.append(pill, body);
    });
    setCymaticMode(res.cymatic.m, res.cymatic.n, res.cymatic.col, res.cymatic.hz, res.cymatic.dis);
  }

  function buildAutonomyCard() {
    const card = document.createElement('div');
    card.id = 'nwAutonomyCard';
    card.className = 'nw-syn-card';

    const head = document.createElement('div');
    head.className = 'nw-syn-head';
    const kicker = document.createElement('span');
    kicker.className = 'nw-syn-kicker';
    kicker.textContent = 'AUTONOMY DIAL & GUARDRAIL SIMULATOR';
    const badge = document.createElement('span');
    badge.className = 'nw-syn-badge';
    badge.textContent = 'EXPLAINABLE POLICY';
    head.append(kicker, badge);

    const dialRow = document.createElement('div');
    dialRow.className = 'nw-btn-row';
    const levels = [
      { id: 'observe', label: '1 · OBSERVE' },
      { id: 'draft', label: '2 · DRAFT + APPROVE', cls: 'is-amber' },
      { id: 'guarded', label: '3 · GUARDED AUTO' }
    ];
    const levelBtns = [];
    const scenBtns = [];
    const box = document.createElement('div');
    box.className = 'nw-autonomy-box';

    for (const lv of levels) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = lv.cls ? `nw-syn-btn ${lv.cls}` : 'nw-syn-btn';
      b.dataset.level = lv.id;
      b.setAttribute('aria-pressed', String(lv.id === state.autonomyLevel));
      b.textContent = lv.label;
      b.addEventListener('click', () => {
        state.autonomyLevel = lv.id;
        updateAutonomyReadout(box, levelBtns, scenBtns);
      });
      levelBtns.push(b);
      dialRow.append(b);
    }

    const scenRow = document.createElement('div');
    scenRow.className = 'nw-btn-row';
    scenRow.style.marginTop = '8px';
    const scenarios = [
      { id: 'blast', label: 'Patch shift-guard.js' },
      { id: 'mspr', label: 'PR K-18/ms#1 CI' },
      { id: 'workflow', label: 'Edit .github/workflows/' },
      { id: 'sonar', label: 'Edit sonar-project.properties' }
    ];
    for (const sc of scenarios) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = sc.id === 'workflow' || sc.id === 'sonar' ? 'nw-syn-btn is-crimson' : 'nw-syn-btn';
      b.dataset.scenario = sc.id;
      b.setAttribute('aria-pressed', String(sc.id === state.scenarioKey));
      b.textContent = sc.label;
      b.addEventListener('click', () => {
        state.scenarioKey = sc.id;
        updateAutonomyReadout(box, levelBtns, scenBtns);
      });
      scenBtns.push(b);
      scenRow.append(b);
    }

    const initial = evaluateAutonomyPolicy(state.autonomyLevel, state.scenarioKey);
    const initPill = document.createElement('span');
    initPill.className = `nw-verdict-pill ${initial.tone}`;
    initPill.textContent = initial.verdict;
    const initText = document.createElement('div');
    initText.textContent = initial.reason;
    box.append(initPill, initText);

    card.append(head, dialRow, scenRow, box);
    return card;
  }

  function buildBudgetRoiCard() {
    const card = document.createElement('div');
    card.id = 'nwBudgetGaugeCard';
    card.className = 'nw-syn-card';

    const head = document.createElement('div');
    head.className = 'nw-syn-head';
    const kicker = document.createElement('span');
    kicker.className = 'nw-syn-kicker';
    kicker.textContent = 'SPEND-VS-VALUE BUDGET BURN GAUGE';
    const badge = document.createElement('span');
    badge.className = 'nw-syn-badge';
    badge.textContent = 'CLICK TO SONIFY ROI';
    head.append(kicker, badge);

    const layout = document.createElement('div');
    layout.className = 'nw-roi-layout';

    const svg = createSvg('svg', { viewBox: '0 0 150 150', class: 'nw-gauge-svg', role: 'img', 'aria-label': 'Overnight compute spend versus human SRE value saved' });
    svg.append(
      createSvg('circle', { cx: 75, cy: 75, r: 58, fill: 'none', stroke: 'rgba(148,163,184,0.18)', 'stroke-width': 10 }),
      createSvg('circle', { cx: 75, cy: 75, r: 58, fill: 'none', stroke: '#34d399', 'stroke-width': 10, 'stroke-linecap': 'round', 'stroke-dasharray': '334 365', transform: 'rotate(-90 75 75)' }),
      createSvg('circle', { cx: 75, cy: 75, r: 42, fill: 'none', stroke: 'rgba(148,163,184,0.16)', 'stroke-width': 7 }),
      createSvg('circle', { cx: 75, cy: 75, r: 42, fill: 'none', stroke: '#fbbf24', 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-dasharray': '32 264', transform: 'rotate(-90 75 75)' })
    );
    const tVal = createSvg('text', { x: 75, y: 72, 'text-anchor': 'middle', fill: '#f8fafc', 'font-size': 18, 'font-family': 'monospace', 'font-weight': 800 });
    tVal.textContent = '94%';
    const tSub = createSvg('text', { x: 75, y: 90, 'text-anchor': 'middle', fill: '#34d399', 'font-size': 9.5, 'font-family': 'monospace', 'font-weight': 700 });
    tSub.textContent = 'QUIET WATCH';
    svg.append(tVal, tSub);

    svg.addEventListener('click', () => {
      playHrtfSpatialVoice(329.63, 0.35, { x: -1.4, y: 0.2, z: 1.2 }, { type: 'sine', endFreq: 659.25, volume: 0.045 });
      playHrtfSpatialVoice(493.88, 0.42, { x: 1.4, y: 0.4, z: 1.2 }, { type: 'triangle', delay: 0.1, endFreq: 987.77, volume: 0.036 });
      pulseHaptic([12, 24, 18]);
    });

    const grid = document.createElement('div');
    grid.className = 'nw-roi-stats';
    const cells = [
      { v: '$0.42', l: 'Est. Compute Burn' },
      { v: '6.0 hrs', l: 'Shift Watch Span' },
      { v: '4.5 hrs', l: 'SRE Triage Saved' },
      { v: '0 Leaks', l: 'Budget Violations' }
    ];
    for (const c of cells) {
      const box = document.createElement('div');
      box.className = 'nw-roi-cell';
      const strong = document.createElement('strong');
      strong.textContent = c.v;
      const span = document.createElement('span');
      span.textContent = c.l;
      box.append(strong, span);
      grid.append(box);
    }

    layout.append(svg, grid);
    card.append(head, layout);
    return card;
  }

  function buildAuditDiffCard() {
    const card = document.createElement('div');
    card.id = 'nwAuditDiffCard';
    card.className = 'nw-syn-card';

    const head = document.createElement('div');
    head.className = 'nw-syn-head';
    const kicker = document.createElement('span');
    kicker.className = 'nw-syn-kicker';
    kicker.textContent = 'BEFORE / AFTER AUDIT DIFFS & 1-CLICK REVERT';
    const badge = document.createElement('span');
    badge.className = 'nw-syn-badge';
    badge.textContent = 'REVERSIBLE PROOF';
    head.append(kicker, badge);

    const list = document.createElement('div');
    list.className = 'nw-diff-list';
    const diffs = [
      {
        title: 'src/shift-guard.js · evaluateBlastRadius (4/4 Vectors Blocked)',
        del: '- if (file.startsWith(p)) violations.push(file); totalLines += lines;',
        add: '+ const norm = path.posix.normalize(raw).toLowerCase(); if (!Number.isFinite(lines) || lines < 0) reject();',
        proof: 'verify:unseeded · 4/4 mutants killed',
        revert: 'git checkout HEAD~1 -- src/shift-guard.js'
      },
      {
        title: 'K-18/ms#1 · External OSS Node 22 CI + Guard Test',
        del: '- (no automated GitHub Actions test gate on PR branch)',
        add: '+ .github/workflows/ci.yml (Node 22) + test/nightwatch-edge-cases.test.mjs',
        proof: 'docs/EXTERNAL_REPO_PROOF.json · 61cbba1',
        revert: 'git revert 61cbba1'
      }
    ];

    diffs.forEach((d, idx) => {
      const item = document.createElement('div');
      item.className = idx === 0 ? 'nw-diff-item is-open' : 'nw-diff-item';

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'nw-diff-toggle';
      const titleSpan = document.createElement('span');
      titleSpan.textContent = d.title;
      const arrow = document.createElement('span');
      arrow.textContent = idx === 0 ? 'OPEN' : 'EXPAND';
      toggle.append(titleSpan, arrow);

      toggle.addEventListener('click', () => {
        runViewTransition(() => {
          const open = item.classList.toggle('is-open');
          arrow.textContent = open ? 'OPEN' : 'EXPAND';
        });
        playHrtfSpatialVoice(587.33, 0.16, { x: idx === 0 ? -0.8 : 0.8, y: 0, z: 1.5 }, { volume: 0.032 });
      });

      const body = document.createElement('div');
      body.className = 'nw-diff-body';
      const code = document.createElement('div');
      code.className = 'nw-diff-code';
      const delLine = document.createElement('span');
      delLine.className = 'nw-diff-del';
      delLine.textContent = d.del;
      const addLine = document.createElement('span');
      addLine.className = 'nw-diff-add';
      addLine.textContent = d.add;
      code.append(delLine, addLine);

      const foot = document.createElement('div');
      foot.className = 'nw-diff-foot';
      const proofSpan = document.createElement('span');
      proofSpan.textContent = d.proof;

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'nw-syn-btn';
      copyBtn.textContent = 'Copy Revert Cmd';
      copyBtn.addEventListener('click', () => {
        globalThis.navigator?.clipboard?.writeText?.(d.revert).catch(() => null);
        copyBtn.textContent = 'Copied Revert!';
        playHrtfSpatialVoice(880, 0.2, { x: 0, y: 0.5, z: 1.2 }, { type: 'triangle', volume: 0.036 });
        pulseHaptic(18);
        setTimeout(() => { copyBtn.textContent = 'Copy Revert Cmd'; }, 1800);
      });

      foot.append(proofSpan, copyBtn);
      body.append(code, foot);
      item.append(toggle, body);
      list.append(item);
    });

    card.append(head, list);
    return card;
  }

  function toggleStageMode(btn) {
    state.stageMode = !state.stageMode;
    runViewTransition(() => {
      document.body.classList.toggle('nw-stage-projector', state.stageMode);
    });
    const target = btn || document.getElementById('nwStageModeBtn');
    if (target) {
      target.setAttribute('aria-pressed', String(state.stageMode));
      target.textContent = state.stageMode ? 'STAGE: ON' : 'STAGE';
    }
    playHrtfSpatialVoice(state.stageMode ? 783.99 : 440, 0.24, { x: 0, y: 0.8, z: 1 }, { volume: 0.04 });
    pulseHaptic(16);
  }

  function mountStageButtonAndStoryRail() {
    const pill = document.getElementById('nwHyperPill');
    if (pill && !document.getElementById('nwStageModeBtn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'nwStageModeBtn';
      btn.className = 'nw-hyper-btn';
      btn.setAttribute('aria-pressed', 'false');
      btn.title = 'Toggle High-Contrast Stage Projector Mode (Alt+P)';
      btn.textContent = 'STAGE';
      btn.addEventListener('click', () => { toggleStageMode(btn); });
      pill.append(btn);
    }

    globalThis.addEventListener('keydown', (ev) => {
      if (ev.altKey && ev.key.toLowerCase() === 'p') {
        ev.preventDefault();
        toggleStageMode(null);
      }
    });

    if (document.getElementById('nwStoryRail')) return;
    const chapterIds = ['threeLayerOverview', 'morningReportShowcase', 'nwSynesthesiaDeck', 'overnightRoiStrip', 'browserCryptoLab', 'triEngineIntegrationsHub'];
    const chapters = chapterIds.map((id) => document.getElementById(id)).filter(Boolean);
    if (chapters.length < 3) return;

    const rail = document.createElement('nav');
    rail.id = 'nwStoryRail';
    rail.setAttribute('aria-label', 'Shift Story Chapters');
    const dots = chapters.map((sec, idx) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = idx === 0 ? 'nw-story-dot is-active' : 'nw-story-dot';
      dot.title = `Chapter 0${idx + 1}: #${sec.id}`;
      dot.addEventListener('click', () => {
        sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
        playHrtfSpatialVoice(392 + idx * 64, 0.22, { x: (idx - 2.5) * 0.6, y: 0.2, z: 1.5 }, { volume: 0.03 });
        pulseHaptic(10);
      });
      rail.append(dot);
      return dot;
    });
    document.body.append(rail);

    const syncDots = () => {
      let current = 0;
      chapters.forEach((sec, idx) => {
        if (sec.getBoundingClientRect().top <= (globalThis.innerHeight || 800) * 0.45) current = idx;
      });
      if (current === state.activeChapter) return;
      state.activeChapter = current;
      dots.forEach((d, idx) => { d.classList.toggle('is-active', idx === current); });
    };
    globalThis.addEventListener('scroll', syncDots, { passive: true });
  }

  function mountSynesthesiaDeck() {
    if (document.getElementById('nwSynesthesiaDeck')) return;
    const deck = document.createElement('div');
    deck.id = 'nwSynesthesiaDeck';
    deck.append(
      buildCymaticsCard(),
      buildAutonomyCard(),
      buildBudgetRoiCard(),
      buildAuditDiffCard()
    );

    const anchor = document.getElementById('nwImmersionDeck')
      || document.getElementById('nwOrbitalStage')
      || document.getElementById('morningReportShowcase')
      || document.querySelector('main');

    if ((anchor?.id === 'nwImmersionDeck' || anchor?.id === 'nwOrbitalStage') && anchor.parentElement) {
      anchor.parentElement.insertBefore(deck, anchor.nextSibling);
    } else if (anchor) {
      anchor.prepend(deck);
    } else {
      document.body.prepend(deck);
    }

    mountStageButtonAndStoryRail();
  }

  mountSynesthesiaDeck();
})();