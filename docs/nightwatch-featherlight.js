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