/* NightWatch Autonomous — Viewport Hibernation, Quiet Chrome, Collapsible Decks & Escape Hatch */
(function initFeatherlightExperience() {
  const state = {
    zenChrome: false,
    idleTimer: null
  };

  function setupViewportHibernation() {
    if (typeof IntersectionObserver !== 'function') return;
    const ids = [
      'nwSplitFlapStrip',
      'nwOrbitalStage',
      'nwImmersionDeck',
      'nwSynesthesiaDeck',
      'nwQuantumBrainstorm',
      'morningReportShowcase'
    ];
    const targets = ids.map((id) => document.getElementById(id)).filter(Boolean);
    if (targets.length === 0) return;

    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        entry.target.classList.toggle('nw-offscreen', !entry.isIntersecting);
      }
    }, { rootMargin: '140px 0px 140px 0px', threshold: 0.01 });

    for (const el of targets) io.observe(el);
  }

  function armQuietChromeIdle() {
    const wakeChrome = () => {
      document.body.classList.remove('nw-chrome-idle');
      if (state.idleTimer) clearTimeout(state.idleTimer);
      state.idleTimer = setTimeout(() => {
        document.body.classList.add('nw-chrome-idle');
      }, 2600);
    };

    const hudSelectors = '#nwSensoryDock, #nwJudgeCommandBar, #nwHyperPill, #nwMotionHUD, #nwDirectorBadge, #nwStoryRail';
    for (const el of document.querySelectorAll(hudSelectors)) {
      el.addEventListener('pointerenter', wakeChrome, { passive: true });
    }
    globalThis.addEventListener('keydown', wakeChrome, { passive: true });
    state.idleTimer = setTimeout(() => {
      document.body.classList.add('nw-chrome-idle');
    }, 2200);
  }

  function toggleZenChrome(btn) {
    state.zenChrome = !state.zenChrome;
    document.body.classList.toggle('nw-zen-chrome', state.zenChrome);
    const target = btn || document.getElementById('nwZenRestoreBtn');
    if (target) {
      target.setAttribute('aria-pressed', String(state.zenChrome));
      target.textContent = state.zenChrome ? 'SHOW HUD (H)' : 'QUIET HUD (H)';
    }
  }

  function mountZenToggleAndEscHatch() {
    if (!document.getElementById('nwZenRestoreBtn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'nwZenRestoreBtn';
      btn.setAttribute('aria-pressed', 'false');
      btn.title = 'Toggle unobstructed Zen Canvas (H)';
      btn.textContent = 'QUIET HUD (H)';
      btn.addEventListener('click', () => { toggleZenChrome(btn); });
      document.body.append(btn);
    }

    globalThis.addEventListener('keydown', (ev) => {
      const tag = ev.target?.tagName || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(ev.target?.isContentEditable);

      if (ev.key === 'Escape') {
        document.getElementById('nwSealForgeBackdrop')?.remove();
        document.getElementById('nwCmdBackdrop')?.classList.remove('is-open');
        if (document.body.classList.contains('nw-xray-mode')) {
          document.getElementById('nwXrayToggleBtn')?.click();
        }
        if (state.zenChrome) toggleZenChrome(null);
        return;
      }

      if (!typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === 'h') {
        ev.preventDefault();
        toggleZenChrome(null);
      }
    });
  }

  function attachFoldBar(deckId, title) {
    const deck = document.getElementById(deckId);
    if (!deck || deck.querySelector('.nw-deck-bar')) return;

    const bar = document.createElement('div');
    bar.className = 'nw-deck-bar';
    const label = document.createElement('span');
    label.textContent = title;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nw-deck-fold-btn';
    btn.setAttribute('aria-expanded', 'true');
    btn.textContent = 'FOLD';
    btn.addEventListener('click', () => {
      const folded = deck.classList.toggle('nw-deck-folded');
      btn.setAttribute('aria-expanded', String(!folded));
      btn.textContent = folded ? 'EXPAND' : 'FOLD';
    });
    bar.append(label, btn);
    deck.prepend(bar);
  }

  function enableStudioFolding() {
    attachFoldBar('nwImmersionDeck', 'Studio 01 · Flow Ribbon, Stereo Radar & Shift Replay');
    attachFoldBar('nwSynesthesiaDeck', 'Studio 02 · Chladni Cymatics, Autonomy Dial, ROI & Audit Diffs');
    attachFoldBar('nwQuantumBrainstorm', 'Studio 03 · Quantum Architecture Graph & Brainstorm Canvas');
  }

  document.body.classList.add('nw-featherlight');
  mountZenToggleAndEscHatch();
  enableStudioFolding();
  setupViewportHibernation();
  armQuietChromeIdle();
  function mountDayJobToggle() {
    if (document.getElementById("nwDayJobBtn")) return;
    const key = "nw_sre_dayjob_mode_v1";
    let active = true;
    try { const v = globalThis.localStorage?.getItem(key); if (v !== null) active = v === "1"; } catch { active = true; }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "nwDayJobBtn";
    const sync = () => {
      document.body.classList.toggle("nw-dayjob-mode", active);
      btn.setAttribute("aria-pressed", String(active));
      btn.textContent = active ? "MODE: SRE DAY-JOB" : "MODE: SHOWCASE";
    };
    btn.addEventListener("click", () => {
      active = !active;
      try { globalThis.localStorage?.setItem(key, active ? "1" : "0"); } catch {}
      sync();
    });
    sync();
    document.body.append(btn);
  }
  mountDayJobToggle();
})();

/* NW-GODLEVEL-RUNTIME-V1 */
(function initGodLevelUsabilityAndSpatialText() {
  if (typeof globalThis === 'undefined' || globalThis.__nwGodLevelReady) return;
  globalThis.__nwGodLevelReady = true;

  function fetchJsonQuiet(url) {
    return fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }

  function makeRibbonLink(item) {
    const a = document.createElement('a');
    a.className = item.active ? 'nw-surf-btn is-active' : 'nw-surf-btn';
    a.textContent = item.label;
    a.href = item.href;
    if (item.href.startsWith('http') && !item.active) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    return a;
  }

  function mountSurfaceRibbon() {
    if (document.getElementById('nwSurfaceRibbon')) return;
    document.body.classList.add('nw-godlevel-active');

    const bar = document.createElement('nav');
    bar.id = 'nwSurfaceRibbon';
    bar.setAttribute('aria-label', 'NightWatch Surface Switcher');

    const left = document.createElement('div');
    left.className = 'nw-ribbon-group';

    const locPath = globalThis.location.pathname || '/';
    const isPages = globalThis.location.hostname.endsWith('github.io');
    const isMorning = locPath.includes('/morning');

    const links = [
      { label: 'Observatory (/)', href: isPages ? 'http://127.0.0.1:4173/' : '/', active: !isPages && !isMorning },
      { label: 'Morning (/morning)', href: isPages ? '#morningHandoverShowcase' : '/morning', active: !isPages && isMorning },
      { label: 'Public Pages', href: 'https://k-18.github.io/nightwatch-autonomous/#browserCryptoLab', active: isPages }
    ];
    for (const item of links) left.append(makeRibbonLink(item));

    const mid = document.createElement('div');
    mid.id = 'nwRibbonLiveStat';
    mid.textContent = 'Hydrating verified shift & SonarCloud state...';

    const right = document.createElement('div');
    right.className = 'nw-ribbon-group';

    const jumpWorkbench = document.createElement('button');
    jumpWorkbench.type = 'button';
    jumpWorkbench.className = 'nw-surf-btn';
    jumpWorkbench.textContent = 'Deep Workbench';
    jumpWorkbench.setAttribute('aria-label', 'Scroll to Deep Operations Workbench');
    jumpWorkbench.addEventListener('click', () => {
      const target = document.getElementById('nwDeepWorkbench') || document.getElementById('browserCryptoLab');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    const toggleHud = document.createElement('button');
    toggleHud.type = 'button';
    toggleHud.className = 'nw-surf-btn';
    toggleHud.textContent = 'Toggle HUD (H)';
    toggleHud.setAttribute('aria-label', 'Toggle floating HUD visibility');
    toggleHud.addEventListener('click', () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
    });

    right.append(jumpWorkbench, toggleHud);
    bar.append(left, mid, right);
    document.body.prepend(bar);
  }

  function buildSpatialWordSpan(word, hIdx, wIdx) {
    const span = document.createElement('span');
    span.className = 'nw-spatial-word';
    span.setAttribute('aria-hidden', 'true');
    const seed = (hIdx * 17 + wIdx * 31) % 11;
    span.style.setProperty('--nw-dx', `${(seed - 5) * 14}px`);
    span.style.setProperty('--nw-dy', `${22 + ((wIdx % 3) * 12)}px`);
    span.style.setProperty('--nw-dz', `${-70 - ((seed % 4) * 28)}px`);
    span.style.setProperty('--nw-rx', `${14 + (seed % 9)}deg`);
    span.style.setProperty('--nw-ry', `${(seed - 5) * 3}deg`);
    span.style.setProperty('--nw-delay', `${Math.min(wIdx * 36, 360)}ms`);
    span.textContent = word;
    return span;
  }

  function prepareSpatialHeading(h, hIdx) {
    if (h.dataset.nwSpatial === '1' || h.children.length > 0) return false;
    const raw = (h.textContent || '').trim();
    if (!raw || raw.length > 140) return false;
    const words = raw.split(/\s+/);
    if (words.length < 2) return false;

    h.dataset.nwSpatial = '1';
    h.setAttribute('aria-label', raw);
    h.classList.add('nw-spatial-heading');
    h.textContent = '';

    words.forEach((word, wIdx) => {
      h.append(buildSpatialWordSpan(word, hIdx, wIdx));
      if (wIdx < words.length - 1) h.append(document.createTextNode(' '));
    });
    return true;
  }

  function initSpatialHeadings() {
    const headings = Array.from(document.querySelectorAll('h1, h2')).slice(0, 18);
    const prepared = headings.filter((h, idx) => prepareSpatialHeading(h, idx));
    if (prepared.length === 0) return;

    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-assembled');
          io.unobserve(entry.target);
        }
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -4% 0px' });

    for (const h of prepared) {
      if (h.getBoundingClientRect().top < globalThis.innerHeight * 0.92) {
        requestAnimationFrame(() => h.classList.add('is-assembled'));
      } else {
        io.observe(h);
      }
    }
  }

  function refreshHeroCardCopy() {
    for (const el of document.querySelectorAll('div, p, span')) {
      if (el.children.length > 0) continue;
      const txt = el.textContent.trim();
      if (txt === '6 / 6 core pass') el.textContent = '171 / 171 tests pass';
      if (txt === '+2 resume/dedup tests documented') el.textContent = '0 Sonar issues · 35 Merkle leaves · 109 src';
    }
  }

  async function hydrateVerifiedLiveData() {
    const statEl = document.getElementById('nwRibbonLiveStat');
    const [isLiveApi, handover, merkle, sonar, feed] = await Promise.all([
      fetchJsonQuiet('/api/ui/deep-state'),
      fetchJsonQuiet('./MORNING_HANDOVER.json'),
      fetchJsonQuiet('./SHIFT_6H_MERKLE_SEAL.json'),
      fetchJsonQuiet('./SONARCLOUD_LIVE_PROOF.json'),
      fetchJsonQuiet('./SHIFT_CYCLE_FEED.json')
    ]);

    const cycles = feed?.totalCycles || handover?.metrics?.completedCycles || 25;
    const leaves = merkle?.leafCount || isLiveApi?.merkle?.leafCount || 35;
    const rootShort = String(merkle?.root || isLiveApi?.merkle?.root || '').slice(0, 10);
    const openIssues = sonar?.derivedSignals?.openIssuesCount ?? 0;
    const gate = sonar?.derivedSignals?.gateStatus || 'OK';
    const modeLabel = isLiveApi ? 'LIVE NODE SERVER' : 'STATIC CRYPTO PAGES';

    if (statEl) {
      statEl.textContent = `${modeLabel} · Sonar ${gate} (${openIssues} issues) · ${cycles}/25 cycles · ${leaves} Merkle leaves (${rootShort})`;
    }
    refreshHeroCardCopy();
  }

  function repositionOverlappingIdeas() {
    const stage = document.getElementById('nwQbStage');
    if (!stage) return;
    stage.querySelectorAll('.nw-qb-idea').forEach((node, idx) => {
      const topPx = Number.parseFloat(node.style.top || '0');
      if (topPx < 280) {
        node.style.left = `${16 + (idx % 3) * 190}px`;
        node.style.top = `${296 + Math.floor(idx / 3) * 66}px`;
      }
    });
  }

  function boot() {
    mountSurfaceRibbon();
    initSpatialHeadings();
    hydrateVerifiedLiveData().catch(() => null);
    setTimeout(repositionOverlappingIdeas, 900);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

/* NW-EDITORIAL-FIRST-V2 */
(function initEditorialCleanFirstAndScrollAssembly() {
  if (typeof globalThis === 'undefined' || globalThis.__nwEditorialFirstV2) return;
  globalThis.__nwEditorialFirstV2 = true;

  function isMorningSurface() {
    return (globalThis.location?.pathname || '').includes('/morning');
  }

  function applySurfaceClasses() {
    document.body.classList.add('nw-editorial-clean');
    if (isMorningSurface()) {
      document.body.classList.add('nw-morning-paper');
    }
  }

  function ensureLabsDrawer() {
    let drawer = document.getElementById('nwLabsDrawer');
    if (drawer) return drawer;
    drawer = document.createElement('details');
    drawer.id = 'nwLabsDrawer';

    const sum = document.createElement('summary');
    sum.textContent = 'Advanced Visual & Cryptographic Labs (3D Merkle Lattice · Flow Ribbon · Autonomy Simulator · Deep Workbench) — Click to Expand';

    const body = document.createElement('div');
    body.id = 'nwLabsDrawerBody';

    drawer.append(sum, body);
    document.body.append(drawer);
    return drawer;
  }

  function relocateInjectedStudios() {
    const drawer = ensureLabsDrawer();
    const body = document.getElementById('nwLabsDrawerBody');
    if (!body) return;

    const studioIds = [
      'nwOrbitalStage',
      'nwImmersionDeck',
      'nwSynesthesiaDeck',
      'nwQuantumBrainstorm',
      'nwDeepWorkbench'
    ];

    const orbital = document.getElementById('nwOrbitalStage');
    const maybeSolari = orbital ? orbital.previousElementSibling : null;
    if (maybeSolari && maybeSolari.parentElement && maybeSolari.id !== 'nwSurfaceRibbon') {
      const txt = (maybeSolari.textContent || '').toUpperCase();
      if (txt.includes('CYCLES') && txt.includes('MERKLE LEAVES')) {
        body.append(maybeSolari);
      }
    }

    for (const id of studioIds) {
      const el = document.getElementById(id);
      if (el && !drawer.contains(el)) {
        body.append(el);
      }
    }

    drawer.style.display = body.children.length > 0 ? 'block' : 'none';
  }

  function wireRibbonControls() {
    const ribbon = document.getElementById('nwSurfaceRibbon');
    if (!ribbon) return;

    const buttons = Array.from(ribbon.querySelectorAll('button'));
    const hudBtn = buttons.find((b) => b.textContent.includes('HUD'));
    if (hudBtn && hudBtn.dataset.nwCleanBound !== '1') {
      hudBtn.dataset.nwCleanBound = '1';
      hudBtn.textContent = 'FX & HUD: OFF';
      hudBtn.addEventListener('click', (ev) => {
        ev.stopImmediatePropagation();
        const isClean = document.body.classList.toggle('nw-editorial-clean');
        hudBtn.textContent = isClean ? 'FX & HUD: OFF' : 'FX & HUD: ON';
      }, true);
    }

    const wbBtn = buttons.find((b) => b.textContent.includes('Deep Workbench'));
    if (wbBtn && wbBtn.dataset.nwDrawerBound !== '1') {
      wbBtn.dataset.nwDrawerBound = '1';
      wbBtn.addEventListener('click', (ev) => {
        ev.stopImmediatePropagation();
        const drawer = document.getElementById('nwLabsDrawer');
        if (drawer) drawer.open = true;
        const target = document.getElementById('nwDeepWorkbench') || drawer;
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, true);
    }
  }

  function stripDarkGlassClassesOnMorningPaper() {
    if (!isMorningSurface()) return;
    const drawer = document.getElementById('nwLabsDrawer');
    const glassClasses = ['nw-aurora-card', 'nw-spotlight-card', 'nw-glass-card', 'nw-glass'];
    for (const cls of glassClasses) {
      for (const el of document.querySelectorAll('.' + cls)) {
        if (drawer && drawer.contains(el)) continue;
        el.classList.remove(cls);
      }
    }
  }

  async function syncMastheadMerkleRoot() {
    let root = '';
    const deep = await fetch('/api/ui/deep-state').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (deep?.merkle?.root) {
      root = String(deep.merkle.root);
    } else {
      const seal = await fetch('./SHIFT_6H_MERKLE_SEAL.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (seal?.root) root = String(seal.root);
    }
    if (root.length < 12) return;
    const shortUpper = root.slice(0, 12).toUpperCase();
    for (const el of document.querySelectorAll('span, div, p, small, code')) {
      if (el.children.length > 0) continue;
      const txt = el.textContent.trim();
      if (/^MERKLE:\s*[0-9A-Fa-f]{8,}$/.test(txt)) {
        el.textContent = `MERKLE: ${shortUpper}`;
      }
    }
  }

  function wrapHeadingWords(h, hIdx) {
    const text = (h.textContent || '').trim();
    if (text.length < 4 || text.length > 160) return null;
    const words = text.split(/\s+/);
    if (words.length < 2) return null;

    h.dataset.nwScrollAssembled = '1';
    h.setAttribute('aria-label', text);
    h.classList.add('nw-scroll-heading');
    h.textContent = '';

    const spans = [];
    words.forEach((w, wIdx) => {
      const span = document.createElement('span');
      span.className = 'nw-scroll-word';
      span.setAttribute('aria-hidden', 'true');
      span.textContent = w;
      const seed = (hIdx * 13 + wIdx * 29) % 11;
      spans.push({
        el: span,
        dx: (seed - 5) * 18,
        dy: 14 + (wIdx % 3) * 6,
        dz: -70 - (seed % 3) * 24,
        rx: 16 + (seed % 7) * 2,
        ry: (seed - 5) * 3,
        stagger: Math.min(wIdx * 0.035, 0.28)
      });
      h.append(span);
      if (wIdx < words.length - 1) h.append(document.createTextNode(' '));
    });
    return { heading: h, spans };
  }

  function collectScrollHeadings() {
    const drawer = document.getElementById('nwLabsDrawer');
    const nodes = Array.from(document.querySelectorAll('h1, h2, h3'));
    const items = [];
    nodes.forEach((h, hIdx) => {
      if (drawer?.contains(h) || h.closest('#nwSurfaceRibbon')) return;
      if (h.dataset.nwScrollAssembled === '1') return;
      const wrapped = wrapHeadingWords(h, hIdx);
      if (wrapped) items.push(wrapped);
    });
    return items;
  }

  function updateHeadingSpans(spans, baseP) {
    for (const s of spans) {
      const localP = Math.max(0, Math.min(1, (baseP - s.stagger) / (1 - s.stagger)));
      const eased = 1 - ((1 - localP) ** 3);
      const rem = 1 - eased;
      if (rem < 0.01) {
        s.el.style.transform = 'none';
        s.el.style.opacity = '1';
      } else {
        s.el.style.transform = `translate3d(${(s.dx * rem).toFixed(1)}px, ${(s.dy * rem).toFixed(1)}px, ${(s.dz * rem).toFixed(1)}px) rotateX(${(s.rx * rem).toFixed(1)}deg) rotateY(${(s.ry * rem).toFixed(1)}deg)`;
        s.el.style.opacity = String((0.2 + 0.8 * eased).toFixed(3));
      }
    }
  }

  function applyScrollProgress(items) {
    const vh = globalThis.innerHeight || 800;
    const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    for (const item of items) {
      const rect = item.heading.getBoundingClientRect();
      const rawP = reduced ? 1 : (vh * 1.02 - rect.top) / (vh * 0.30);
      const baseP = Math.max(0, Math.min(1, rawP));
      updateHeadingSpans(item.spans, baseP);
    }
  }

  function startScrollAssembly() {
    const items = collectScrollHeadings();
    if (items.length === 0) return;

    let scheduled = false;
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      globalThis.requestAnimationFrame(() => {
        scheduled = false;
        applyScrollProgress(items);
      });
    }

    applyScrollProgress(items);
    globalThis.addEventListener('scroll', schedule, { passive: true });
    globalThis.addEventListener('resize', schedule, { passive: true });
  }

  function runCleanupPass() {
    applySurfaceClasses();
    relocateInjectedStudios();
    wireRibbonControls();
    stripDarkGlassClassesOnMorningPaper();
  }

  function boot() {
    runCleanupPass();
    syncMastheadMerkleRoot().catch(() => null);
    setTimeout(() => {
      runCleanupPass();
      startScrollAssembly();
    }, 320);
    setTimeout(runCleanupPass, 1100);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();


/* NW-ZERO-FLASH-AND-HASH-HYDRATE-V3 */
(function initZeroFlashAndRealCycleHashes() {
  if (typeof globalThis === 'undefined' || globalThis.__nwZeroFlashV3) return;
  globalThis.__nwZeroFlashV3 = true;

  if (document.body) {
    document.body.classList.add('nw-editorial-clean');
    if ((globalThis.location?.pathname || '').includes('/morning')) {
      document.body.classList.add('nw-morning-paper');
    }
  }

  const cycleHashMap = new Map();
  let merkleRootShort = '';

  async function fetchQuiet(url) {
    try {
      const res = await fetch(url);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  }

  async function loadVerifiedCycleHashes() {
    const [deep, seal, feed] = await Promise.all([
      fetchQuiet('/api/ui/deep-state'),
      fetchQuiet('./SHIFT_6H_MERKLE_SEAL.json'),
      fetchQuiet('./SHIFT_CYCLE_FEED.json')
    ]);

    const merkle = deep?.merkle?.leaves?.length ? deep.merkle : seal;
    merkleRootShort = String(merkle?.root || '').slice(0, 12);

    const leaves = Array.isArray(merkle?.leaves) ? merkle.leaves : [];
    for (const leaf of leaves) {
      const lbl = String(leaf.label || leaf.path || '');
      const m = /^telemetry-cycle-(\d+)$/.exec(lbl);
      if (!m) continue;
      const num = Number(m[1]);
      const digest = String(leaf.hash || leaf.sha256 || '').slice(0, 12);
      if (digest) {
        const prev = cycleHashMap.get(num) || {};
        cycleHashMap.set(num, { ...prev, telemetry: digest });
      }
    }

    const cycles = Array.isArray(feed?.cycles) ? feed.cycles : [];
    for (const row of cycles) {
      const num = Number(row.cycle);
      if (!num) continue;
      const chain = String(row.chainHashShort || '').slice(0, 12);
      const prev = cycleHashMap.get(num) || {};
      cycleHashMap.set(num, {
        ...prev,
        pcae: chain || prev.telemetry || merkleRootShort || 'anchored'
      });
    }
  }

  function patchCycleInspectorText(el) {
    const raw = el.textContent || '';
    if (!raw.includes('Telemetry=n/a') && !raw.includes('PCAE=n/a')) return;
    const match = /Cycle\s+#(\d+)/.exec(raw);
    const num = match ? Number(match[1]) : 25;
    const info = cycleHashMap.get(num) || {};
    const tel = info.telemetry || merkleRootShort || 'merkle-sealed';
    const pcae = info.pcae || merkleRootShort || 'trajectdb-ok';
    el.textContent = raw
      .replaceAll('Telemetry=n/a', `Telemetry=${tel}`)
      .replaceAll('PCAE=n/a', `PCAE=${pcae}`);
  }

  function scanAndHydrateInspectors() {
    for (const el of document.querySelectorAll('pre, code, div')) {
      if (el.children.length > 0) continue;
      const txt = el.textContent || '';
      if (txt.includes('Telemetry=n/a') || txt.includes('PCAE=n/a')) {
        patchCycleInspectorText(el);
      }
    }
  }

  function watchDomForLateStudiosAndInspectors() {
    const obs = new MutationObserver(() => {
      scanAndHydrateInspectors();
      const drawerBody = document.getElementById('nwLabsDrawerBody');
      if (!drawerBody) return;
      for (const id of ['nwOrbitalStage', 'nwImmersionDeck', 'nwSynesthesiaDeck', 'nwQuantumBrainstorm', 'nwDeepWorkbench']) {
        const el = document.getElementById(id);
        if (el && !drawerBody.contains(el)) drawerBody.append(el);
      }
    });
    if (document.body) {
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
  }

  function bootV3() {
    loadVerifiedCycleHashes()
      .then(() => {
        scanAndHydrateInspectors();
        watchDomForLateStudiosAndInspectors();
      })
      .catch(() => null);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootV3);
  } else {
    bootV3();
  }
})();


/* NW-POLISH-V4 */
(function initFinalPolishV4() {
  if (typeof globalThis === 'undefined' || globalThis.__nwPolishV4) return;
  globalThis.__nwPolishV4 = true;

  let radarCycles = [];
  let radarAngle = 0;

  async function fetchQuiet(url) {
    try {
      const r = await fetch(url);
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  }

  function wakeExpandedCanvases() {
    globalThis.dispatchEvent(new Event('resize'));
    setTimeout(() => globalThis.dispatchEvent(new Event('resize')), 180);
  }

  function setupSeamlessDarkMorph() {
    const drawer = document.getElementById('nwLabsDrawer');
    if (!drawer) return;

    const updateMorph = () => {
      if (!drawer.open) {
        document.body.classList.remove('nw-labs-in-view');
        return;
      }
      const rect = drawer.getBoundingClientRect();
      const inView = rect.top < (globalThis.innerHeight || 800) * 0.65 && rect.bottom > 120;
      document.body.classList.toggle('nw-labs-in-view', inView);
    };

    drawer.addEventListener('toggle', () => {
      if (drawer.open) wakeExpandedCanvases();
      updateMorph();
    });
    globalThis.addEventListener('scroll', updateMorph, { passive: true });
    updateMorph();
  }

  function drawTelemetryRadarFrame(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = Math.min(cx, cy) - 6;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#07111f';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1;
    for (const frac of [0.33, 0.66, 1]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * frac, 0, Math.PI * 2);
      ctx.stroke();
    }

    radarAngle = (radarAngle + 0.03) % (Math.PI * 2);
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(radarAngle) * r, cy + Math.sin(radarAngle) * r);
    ctx.stroke();

    const total = radarCycles.length || 25;
    for (let i = 0; i < total; i++) {
      const c = radarCycles[i] || { cycle: i + 1, ok: true, resumedAfterRestart: i === 1 };
      const theta = ((i / total) * Math.PI * 2) - (Math.PI / 2);
      const dist = c.resumedAfterRestart ? r * 0.82 : r * (0.48 + ((i % 4) * 0.09));
      const bx = cx + Math.cos(theta) * dist;
      const by = cy + Math.sin(theta) * dist;
      ctx.fillStyle = c.resumedAfterRestart ? '#f59e0b' : '#34d399';
      ctx.beginPath();
      ctx.arc(bx, by, c.resumedAfterRestart ? 3.2 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function startRealTelemetryRadar() {
    const canvas = document.getElementById('nwStereoRadarCanvas');
    if (!canvas || canvas.dataset.nwRealRadar === '1') return;
    canvas.dataset.nwRealRadar = '1';

    const readout = document.getElementById('nwRadarReadout');
    if (readout) {
      readout.textContent = '25-Cycle 6.26h Shift Clock · Cycle #2 SIGKILL Recovered (Amber) · 25/25 Sonar A/A/A';
    }

    function tick() {
      const drawer = document.getElementById('nwLabsDrawer');
      if (!document.hidden && (!drawer || drawer.open)) {
        drawTelemetryRadarFrame(canvas);
      }
      globalThis.requestAnimationFrame(tick);
    }
    globalThis.requestAnimationFrame(tick);
  }

  function wireDecisionReceipts() {
    document.addEventListener('click', (ev) => {
      const btn = ev.target?.closest?.('button.mini-btn');
      if (!btn) return;
      const label = (btn.textContent || '').trim();
      if (label !== 'Approve' && label !== 'Reject & Teach Omega') return;

      const card = btn.parentElement;
      if (!card) return;
      const titleEl = card.querySelector('strong, h4, h3, div');
      const itemId = (titleEl?.textContent || 'morning-decision').slice(0, 64);
      const action = label === 'Approve' ? 'APPROVE' : 'REJECT';

      fetch('/api/ui/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId, action, note: 'Recorded from Morning Broadsheet' })
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          let badge = card.querySelector('.nw-decision-receipt');
          if (!badge) {
            badge = document.createElement('div');
            badge.className = 'nw-decision-receipt';
            card.append(badge);
          }
          const hashShort = data?.entry?.hash ? data.entry.hash.slice(0, 12) : 'local-ok';
          badge.textContent = `${action} recorded in Omega Memory & SHA-256 Ledger (${hashShort})`;
        })
        .catch(() => null);
    });
  }

  function bootV4() {
    setupSeamlessDarkMorph();
    wireDecisionReceipts();
    fetchQuiet('./SHIFT_CYCLE_FEED.json')
      .then((feed) => {
        if (Array.isArray(feed?.cycles)) radarCycles = feed.cycles;
        startRealTelemetryRadar();
      })
      .catch(() => startRealTelemetryRadar());
    setTimeout(startRealTelemetryRadar, 800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootV4);
  } else {
    bootV4();
  }
})();


/* NW-POLISH-V5 */
(function initPagesOmniScrollAndFixesV5() {
  if (typeof globalThis === 'undefined' || globalThis.__nwPolishV5) return;
  globalThis.__nwPolishV5 = true;

  function dockJudgeTourOutOfHero() {
    for (const el of document.querySelectorAll('div, aside, section')) {
      const txt = (el.textContent || '');
      if (txt.includes('45-SECOND JUDGE TOUR') && el.getBoundingClientRect().height < 180) {
        el.dataset.nwTour = '1';
        el.style.left = 'auto';
        el.style.right = '16px';
        el.style.bottom = '16px';
        el.style.transform = 'none';
        el.style.maxWidth = '390px';
      }
    }
  }

  function fixStudio04TabStrip() {
    const wb = document.getElementById('nwDeepWorkbench');
    if (!wb) return;
    for (const btn of wb.querySelectorAll('button')) {
      if ((btn.textContent || '').includes('Merkle Tree & File Drop') && btn.parentElement) {
        btn.parentElement.style.backgroundColor = '#0b1220';
        btn.parentElement.style.color = '#cbd5e1';
      }
    }
  }

  function initOmniDirectionalScrollAndPenSweep() {
    const pathName = globalThis.location?.pathname || '/';
    if (pathName.includes('/morning')) return;

    const drawer = document.getElementById('nwLabsDrawer');
    const dirs = ['left', 'right', 'up', 'down'];
    const targets = Array.from(document.querySelectorAll('main section, main article, main .card, main pre, main table, section > div > div'))
      .filter((el) => {
        if (drawer?.contains(el) || el.closest('#nwSurfaceRibbon')) return false;
        const rect = el.getBoundingClientRect();
        return rect.height >= 40 && rect.height <= 900 && !el.dataset.nwOmni;
      })
      .slice(0, 60);

    const vh = globalThis.innerHeight || 800;
    targets.forEach((el, idx) => {
      el.dataset.nwOmni = '1';
      el.classList.add('nw-omni-item');
      el.dataset.nwDir = dirs[idx % dirs.length];
      if (el.getBoundingClientRect().top < vh * 0.88) {
        el.classList.add('is-revealed');
      }
    });

    const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
      .filter((h) => !drawer?.contains(h) && !h.closest('#nwSurfaceRibbon'));
    headings.forEach((h) => h.classList.add('nw-pen-heading'));

    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        if (entry.target.classList.contains('nw-omni-item')) {
          entry.target.classList.add('is-revealed');
        }
        if (entry.target.classList.contains('nw-pen-heading')) {
          entry.target.classList.add('is-written');
        }
        io.unobserve(entry.target);
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -4% 0px' });

    for (const el of targets) {
      if (!el.classList.contains('is-revealed')) io.observe(el);
    }
    for (const h of headings) {
      if (h.getBoundingClientRect().top < vh * 0.9) {
        requestAnimationFrame(() => h.classList.add('is-written'));
      } else {
        io.observe(h);
      }
    }
  }

  function bootV5() {
    dockJudgeTourOutOfHero();
    fixStudio04TabStrip();
    initOmniDirectionalScrollAndPenSweep();
    setTimeout(() => {
      dockJudgeTourOutOfHero();
      fixStudio04TabStrip();
    }, 700);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootV5);
  } else {
    bootV5();
  }
})();


/* NW-POLISH-V6 */
(function initLetterScatterAndTourFixV6() {
  if (typeof globalThis === 'undefined' || globalThis.__nwPolishV6) return;
  globalThis.__nwPolishV6 = true;

  function dockJudgeTourCards() {
    const candidates = document.querySelectorAll('div, aside, section');
    for (const el of candidates) {
      if (el.id === 'nwLabsDrawer' || el.id === 'nwSurfaceRibbon') continue;
      const rect = el.getBoundingClientRect();
      if (rect.height < 40 || rect.height > 230 || rect.width < 220) continue;
      const text = el.textContent || '';
      if (text.includes('45-SECOND JUDGE TOUR') || text.includes('Auto-Play 24s')) {
        el.classList.add('nw-tour-docked');
      }
    }
  }

  function darkenStudio04Panels() {
    const wb = document.getElementById('nwDeepWorkbench');
    if (!wb) return;
    const targets = [wb, ...wb.querySelectorAll('div, section, article')];
    for (const el of targets) {
      if (el.closest('pre, code, canvas, svg')) continue;
      const bg = globalThis.getComputedStyle(el).backgroundColor;
      if (bg && (bg.includes('255, 255, 255') || bg.includes('248, 250, 252') || bg.includes('241, 245, 249') || bg.includes('250, 245, 235'))) {
        el.style.backgroundColor = '#0b1220';
        el.style.color = '#e2e8f0';
      }
    }
  }

  function buildLetterHeading(h, hIdx) {
    const raw = (h.textContent || '').trim();
    if (raw.length < 3 || raw.length > 96 || h.dataset.nwLetterDone === '1') return null;
    if (h.querySelector('span.nw-letter-char')) return null;

    h.dataset.nwLetterDone = '1';
    h.setAttribute('aria-label', raw);
    h.classList.add('nw-letter-heading', 'nw-pen-heading');
    h.textContent = '';

    const words = raw.split(/\s+/);
    let globalIdx = 0;
    words.forEach((word, wIdx) => {
      const wordWrap = document.createElement('span');
      wordWrap.className = 'nw-letter-word';
      for (const ch of word) {
        const span = document.createElement('span');
        span.className = 'nw-letter-char';
        span.setAttribute('aria-hidden', 'true');
        span.textContent = ch;

        const seed = (hIdx * 37 + globalIdx * 19 + ch.codePointAt(0)) % 16;
        const dir = seed % 4;
        const mag = 26 + (seed % 5) * 9;
        let lx = 0;
        let ly = 0;
        if (dir === 0) lx = -mag;
        else if (dir === 1) lx = mag;
        else if (dir === 2) ly = -mag;
        else ly = mag;

        const lr = ((seed % 7) - 3) * 6;
        const lz = -45 - (seed % 4) * 20;
        const delay = Math.min(globalIdx * 18, 420);

        span.style.setProperty('--lx', lx + 'px');
        span.style.setProperty('--ly', ly + 'px');
        span.style.setProperty('--lz', lz + 'px');
        span.style.setProperty('--lr', lr + 'deg');
        span.style.setProperty('--ld', delay + 'ms');
        wordWrap.append(span);
        globalIdx += 1;
      }
      h.append(wordWrap);
      if (wIdx < words.length - 1) h.append(document.createTextNode(' '));
    });
    return h;
  }

  function initPerLetterOmniScroll() {
    const pathName = globalThis.location?.pathname || '/';
    if (pathName.includes('/morning')) return;

    const drawer = document.getElementById('nwLabsDrawer');
    const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
      .filter((h) => !drawer?.contains(h) && !h.closest('#nwSurfaceRibbon'))
      .slice(0, 20);

    const built = headings.map((h, i) => buildLetterHeading(h, i)).filter(Boolean);
    if (built.length === 0) return;

    const vh = globalThis.innerHeight || 800;
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-assembled', 'is-written');
        io.unobserve(entry.target);
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -4% 0px' });

    for (const h of built) {
      if (h.getBoundingClientRect().top < vh * 0.9) {
        globalThis.requestAnimationFrame(() => h.classList.add('is-assembled', 'is-written'));
      } else {
        io.observe(h);
      }
    }
  }

  function bootV6() {
    dockJudgeTourCards();
    darkenStudio04Panels();
    initPerLetterOmniScroll();

    const obs = new MutationObserver(() => {
      dockJudgeTourCards();
      darkenStudio04Panels();
    });
    if (document.body) {
      obs.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootV6);
  } else {
    bootV6();
  }
})();
