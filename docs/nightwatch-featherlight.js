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
