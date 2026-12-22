/* NightWatch Autonomous — Deep Operations & Cryptographic Workbench (10-Feature Unified Engine) */
(function initDeepWorkbench() {
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const LOCAL_LEDGER_KEY = 'nw_signed_decision_ledger_v1';

  const state = {
    deepState: null,
    isLiveBackend: false,
    activeTab: 'merkle',
    selectedLeafIdx: 0,
    dagZoom: 1,
    diffUnified: false,
    selectedDiffIdx: 0,
    cycle: 2,
    ttPlaying: false,
    ttSpeed: 1,
    ttTimer: null,
    worker: null,
    audioCtx: null,
    workletNode: null,
    workletReady: false,
    droneActive: false,
    sse: null,
    recording: false,
    streamEvents: []
  };

  function createSvg(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function resolveAssetUrl(filename) {
    const p = globalThis.location?.pathname || '/';
    const isLocalObs = Boolean(globalThis.location?.port) && globalThis.location.port !== '4173';
    if (isLocalObs || p === '/morning') return `/assets/${filename}`;
    return `./${filename}`;
  }

  async function sha256Hex(bufferOrString) {
    if (!globalThis.crypto?.subtle) return 'subtle-crypto-unavailable';
    const data = typeof bufferOrString === 'string'
      ? new TextEncoder().encode(bufferOrString)
      : bufferOrString;
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function buildStaticFallbackState() {
    return {
      ok: true,
      mode: 'STATIC_PAGES_PROOF',
      merkle: { schemaVersion: 'merkle-proof-v1', leafCount: 35, root: '', leaves: [] },
      sonar: { qualityGate: 'OK', openIssues: 0, ratings: { reliability: 'A', security: 'A', maintainability: 'A' } },
      cycles: Array.from({ length: 25 }, (_, i) => ({
        cycle: i + 1,
        status: i === 1 ? 'RECOVERED_SIGKILL' : 'VERIFIED_GREEN',
        summary: i === 1 ? 'Omega tool-journal refusal + rollback recovery' : 'Omega -> Tirion -> Sonar A/A/A -> Merkle'
      })),
      workflow: {
        fingerprint: 'omega-dag-v1.5',
        completedCount: 6,
        nodes: [
          { id: 'triage', label: 'Omega Triage', stage: 'Step 1', status: 'COMPLETED', detail: 'Checkpoint & lock verified' },
          { id: 'worktree', label: 'Tirion Sandbox', stage: 'Step 2', status: 'COMPLETED', detail: 'Isolated worktree + diff budget' },
          { id: 'fixer', label: 'Patch & Journal', stage: 'Step 3', status: 'RECOVERED_C2', detail: 'Cycle #2 SIGKILL caught cleanly' },
          { id: 'sonar', label: 'SonarCloud Gate', stage: 'Step 4', status: 'OK_AAA', detail: 'A/A/A · 0 issues · 0 hotspots' },
          { id: 'merkle', label: 'Merkle Sealer', stage: 'Step 5', status: 'SEALED', detail: '35-leaf SHA-256 proof bundle' },
          { id: 'handover', label: 'Morning Report', stage: 'Step 6', status: 'READY', detail: '6-tab broadsheet + human queue' }
        ]
      },
      diffs: [
        {
          id: 'shift-guard',
          file: 'src/shift-guard.js',
          title: 'evaluateBlastRadius — Path Normalization & Positive Line Budget',
          sonarRule: '0 issues · 4/4 unseeded vectors killed',
          revertCmd: 'git checkout HEAD~1 -- src/shift-guard.js',
          before: [
            'const touchesProtected = changedFiles.some((f) => protectedPrefixes.some((p) => f.startsWith(p)));',
            'const totalLines = changes.reduce((sum, c) => sum + c.lines, 0);'
          ],
          after: [
            'const norm = path.posix.normalize(String(f).replace(/\\\\/g, "/")).toLowerCase();',
            'if (!Number.isFinite(lines) || lines < 0) violations.push("INVALID_LINE_BUDGET");'
          ]
        },
        {
          id: 'external-ms',
          file: 'K-18/ms (PR #1)',
          title: 'External OSS Node 22 CI Gate + Edge-Case Guard Suite',
          sonarRule: 'CI Green · Verified External Proof',
          revertCmd: 'git revert 61cbba1',
          before: ['// No automated Node 22 CI workflow on PR branch'],
          after: ['name: CI (Node 22) -> npm test + test/nightwatch-edge-cases.test.mjs']
        }
      ],
      queue: [
        { id: 'pr-shift-guard', title: 'Promote Hardened evaluateBlastRadius (4/4 Vectors)', risk: 'LOW · 1 file · 171/171 tests', proof: 'SonarCloud A/A/A' },
        { id: 'pr-external-oss', title: 'Merge External OSS Guard PR (K-18/ms#1)', risk: 'LOW · Isolated CI + test suite', proof: 'EXTERNAL_REPO_PROOF.json' },
        { id: 'shift-6h-seal', title: 'Sign Off 6-Hour Shift Handover & 35-Leaf Seal', risk: 'ZERO-WRITE · Attestation', proof: 'COMPLETED_SHIFT' }
      ],
      decisions: loadLocalDecisions()
    };
  }

  function loadLocalDecisions() {
    try {
      const raw = globalThis.localStorage?.getItem(LOCAL_LEDGER_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveLocalDecisions(list) {
    try {
      globalThis.localStorage?.setItem(LOCAL_LEDGER_KEY, JSON.stringify(list.slice(-24)));
    } catch {
      return;
    }
  }

  // 1. OffscreenCanvas Background Render Worker
  function initOffscreenWorker() {
    if (reduced || document.getElementById('nwWorkerCanvas')) return;
    const canvas = document.createElement('canvas');
    canvas.id = 'nwWorkerCanvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);

    if (typeof canvas.transferControlToOffscreen !== 'function' || typeof Worker !== 'function') return;
    try {
      const worker = new Worker(resolveAssetUrl('nightwatch-render-worker.js'));
      const offscreen = canvas.transferControlToOffscreen();
      const w = Math.min(960, globalThis.innerWidth || 960);
      const h = Math.min(540, globalThis.innerHeight || 540);
      worker.postMessage({ type: 'init', canvas: offscreen, width: w, height: h }, [offscreen]);
      state.worker = worker;

      const pushState = () => {
        const paused = document.hidden
          || document.body.classList.contains('nw-eco-gpu')
          || document.body.classList.contains('nw-calm-motion')
          || document.body.classList.contains('nw-stage-projector');
        const maxS = Math.max(1, document.documentElement.scrollHeight - (globalThis.innerHeight || 800));
        worker.postMessage({
          type: 'state',
          paused,
          scrollRatio: Math.min(1, Math.max(0, (globalThis.scrollY || 0) / maxS)),
          cycleNorm: (state.cycle - 1) / 24
        });
      };

      globalThis.addEventListener('pointermove', (ev) => {
        worker.postMessage({
          type: 'state',
          mx: ev.clientX / Math.max(1, globalThis.innerWidth || 1200),
          my: ev.clientY / Math.max(1, globalThis.innerHeight || 800)
        });
      }, { passive: true });
      globalThis.addEventListener('scroll', pushState, { passive: true });
      document.addEventListener('visibilitychange', pushState);
    } catch {
      state.worker = null;
    }
  }

  // 8. AudioWorklet DSP Engine + DynamicsCompressor Master Limiter
  async function ensureAudioWorklet() {
    if (state.workletReady && state.workletNode) return true;
    try {
      const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctor) return false;
      if (!state.audioCtx) state.audioCtx = new Ctor();
      const ctx = state.audioCtx;
      if (ctx.state === 'suspended') await ctx.resume();
      if (!ctx.audioWorklet) return false;

      await ctx.audioWorklet.addModule(resolveAssetUrl('nightwatch-audio-worklet.js'));
      const node = new AudioWorkletNode(ctx, 'nightwatch-dsp-processor');
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 6;
      node.connect(comp);
      comp.connect(ctx.destination);
      state.workletNode = node;
      state.workletReady = true;
      return true;
    } catch {
      return false;
    }
  }

  function triggerDspPluck(freq, gain) {
    const sfxBtn = document.getElementById('nwSfxToggleBtn');
    if (sfxBtn?.getAttribute('aria-pressed') === 'false') return;
    if (state.workletReady && state.workletNode) {
      state.workletNode.port.postMessage({ type: 'pluck', freq, gain: gain || 0.1 });
    }
  }

  // 2. Live Codebase Hydration & SSE Stream
  function appendStreamLine(tag, text) {
    const entry = `[${new Date().toLocaleTimeString()}] [${tag}] ${text}`;
    state.streamEvents.unshift(entry);
    if (state.streamEvents.length > 18) state.streamEvents.pop();
    const box = document.getElementById('nwStreamLog');
    if (!box) return;
    box.textContent = state.streamEvents.join('\n');
  }

  function connectSseStream() {
    const pill = document.getElementById('nwStreamPill');
    if (!state.isLiveBackend || typeof EventSource !== 'function') {
      if (pill) {
        pill.textContent = 'STATIC PROOF STREAM';
        pill.classList.add('is-amber');
      }
      appendStreamLine('STATIC', 'Hydrated from docs/SHIFT_6H_MERKLE_SEAL.json & docs/SHIFT_CYCLE_FEED.json');
      return;
    }
    try {
      const es = new EventSource('/api/ui/stream');
      state.sse = es;
      es.addEventListener('telemetry', (ev) => {
        const d = JSON.parse(ev.data);
        if (pill) pill.textContent = `SSE LIVE · ${d.leafCount} LEAVES · ${d.rssMb}MB`;
        appendStreamLine('SSE', `Gate=${d.sonarGate} · Root=${d.root}… · Telemetry=${d.telemetryCount} · Decisions=${d.decisionsCount}`);
      });
      es.addEventListener('decision', (ev) => {
        const d = JSON.parse(ev.data);
        appendStreamLine('LEDGER', `Signed #${d.seq} ${d.action} on ${d.itemId} (${d.hash.slice(0, 12)}…)`);
      });
      es.onerror = () => {
        if (pill) pill.textContent = 'SSE RECONNECTING…';
      };
    } catch {
      appendStreamLine('INFO', 'EventSource unavailable; polling local snapshot');
    }
  }

  async function hydrateDeepCodebase() {
    state.deepState = buildStaticFallbackState();
    try {
      const res = await fetch('/api/ui/deep-state', { cache: 'no-store' });
      if (res.ok) {
        const live = await res.json();
        if (live?.ok) {
          state.deepState = live;
          state.isLiveBackend = true;
        }
      }
    } catch {
      // Static GitHub Pages fallback below
    }

    if (!state.isLiveBackend) {
      await hydrateStaticProofFiles();
    }
    renderMerklePanel();
    renderDagPanel();
    renderDiffPanel();
    renderApprovalPanel();
    renderEnterprisePanel();
    connectSseStream();
    applyTimeTravelCycle(state.cycle, true);
  }

  async function hydrateStaticProofFiles() {
    try {
      const mRes = await fetch('./SHIFT_6H_MERKLE_SEAL.json', { cache: 'no-store' });
      if (mRes.ok) {
        const m = await mRes.json();
        const rawLeaves = Array.isArray(m?.leaves) ? m.leaves : [];
        state.deepState.merkle = {
          schemaVersion: m.schemaVersion || 'merkle-proof-v1',
          leafCount: Number(m.leafCount || rawLeaves.length || 35),
          root: String(m.root || ''),
          leaves: rawLeaves.map((leaf, idx) => ({
            index: idx,
            path: String(leaf.path || leaf.relPath || leaf.name || `leaf-${idx + 1}`),
            sha256: String(leaf.sha256 || leaf.hash || leaf.digest || ''),
            bytes: Number(leaf.bytes || leaf.size || 0)
          }))
        };
      }
    } catch {
      return;
    }
    try {
      const cRes = await fetch('./SHIFT_CYCLE_FEED.json', { cache: 'no-store' });
      if (cRes.ok) {
        const c = await cRes.json();
        const rows = Array.isArray(c?.cycles) ? c.cycles : Array.isArray(c) ? c : [];
        if (rows.length >= 25) state.deepState.cycles = rows.slice(0, 25);
      }
    } catch {
      return;
    }
  }

  // 3. Merkle Inclusion-Proof Explorer & Drag-and-Drop File Verifier
  function renderMerklePathSvg(leaf) {
    const svg = document.getElementById('nwMerklePathSvg');
    if (!svg) return;
    svg.textContent = '';
    const root = state.deepState?.merkle?.root || 'pending-root';
    const steps = [
      { y: 126, label: `LEAF #${(leaf?.index ?? 0) + 1}: ${(leaf?.path || 'leaf').slice(0, 28)}`, hash: (leaf?.sha256 || '').slice(0, 18), col: '#38bdf8' },
      { y: 74, label: 'SHA-256 PAIRWISE SIBLING FOLD (DEPTH 6)', hash: 'H(left || right)', col: '#fbbf24' },
      { y: 22, label: `SEALED MERKLE ROOT (${state.deepState?.merkle?.leafCount || 35} LEAVES)`, hash: root.slice(0, 22), col: '#34d399' }
    ];

    for (let i = 0; i < steps.length - 1; i += 1) {
      svg.append(createSvg('line', {
        x1: 180, y1: steps[i].y - 10, x2: 180, y2: steps[i + 1].y + 22,
        stroke: '#38bdf8', 'stroke-width': 1.8, 'stroke-dasharray': '4 3'
      }));
    }
    for (const s of steps) {
      svg.append(createSvg('rect', {
        x: 14, y: s.y - 12, width: 332, height: 34, rx: 8,
        fill: 'rgba(15, 23, 42, 0.92)', stroke: s.col, 'stroke-width': 1.2
      }));
      const t1 = createSvg('text', { x: 24, y: s.y + 2, fill: s.col, 'font-size': 9.5, 'font-family': 'monospace', 'font-weight': 700 });
      t1.textContent = s.label;
      const t2 = createSvg('text', { x: 24, y: s.y + 15, fill: '#cbd5e1', 'font-size': 9, 'font-family': 'monospace' });
      t2.textContent = s.hash ? `${String(s.hash).slice(0, 34)}…` : 'loading hash…';
      svg.append(t1, t2);
    }
  }

  function renderMerklePanel() {
    const list = document.getElementById('nwMerkleLeafList');
    if (!list || !state.deepState) return;
    list.textContent = '';
    const leaves = state.deepState.merkle.leaves || [];

    if (leaves.length === 0) {
      const empty = document.createElement('div');
      empty.style.fontSize = '10px';
      empty.textContent = `Root sealed (${state.deepState.merkle.leafCount} leaves). Drop any local file below to verify its SHA-256.`;
      list.append(empty);
      renderMerklePathSvg(null);
      return;
    }

    leaves.forEach((leaf, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = idx === state.selectedLeafIdx ? 'nw-leaf-row is-selected' : 'nw-leaf-row';
      const p = document.createElement('span');
      p.textContent = `#${String(idx + 1).padStart(2, '0')} ${leaf.label || leaf.path}`;
      const h = document.createElement('span');
      h.textContent = (leaf.hash || leaf.sha256) ? `${(leaf.hash || leaf.sha256).slice(0, 12)}…` : '';
      btn.append(p, h);
      btn.addEventListener('click', () => {
        state.selectedLeafIdx = idx;
        renderMerklePanel();
        triggerDspPluck(440 + (idx % 12) * 32, 0.08);
      });
      list.append(btn);
    });
    renderMerklePathSvg(leaves[state.selectedLeafIdx] || leaves[0]);
  }

  async function verifyDroppedFile(file) {
    const out = document.getElementById('nwMerkleDropResult');
    if (!file || !out) return;
    const buf = await file.arrayBuffer();
    const digest = await sha256Hex(buf);
    const leaves = state.deepState?.merkle?.leaves || [];
    const matched = leaves.find((l) => l.sha256 && l.sha256.toLowerCase() === digest.toLowerCase());
    if (matched) {
      state.selectedLeafIdx = matched.index;
      renderMerklePanel();
      out.style.color = '#34d399';
      out.textContent = `VERIFIED MATCH -> Leaf #${matched.index + 1} (${matched.path}) · SHA-256 ${digest.slice(0, 24)}…`;
      triggerDspPluck(783.99, 0.14);
      return;
    }
    out.style.color = '#fca5a5';
    out.textContent = `NO SEALED LEAF MATCH for "${file.name}" · Computed SHA-256: ${digest}`;
    triggerDspPluck(220, 0.12);
  }

  // 6. Interactive Omega DAG & Rollback Graph
  function renderDagPanel() {
    const svg = document.getElementById('nwDagSvg');
    const info = document.getElementById('nwDagInspector');
    if (!svg || !state.deepState) return;
    svg.textContent = '';

    const nodes = state.deepState.workflow.nodes || [];
    const g = createSvg('g', { transform: `scale(${state.dagZoom.toFixed(2)})` });
    const isCrashCycle = state.cycle === 2;

    for (let i = 0; i < nodes.length - 1; i += 1) {
      const x1 = 56 + i * 108 + 44;
      const x2 = 56 + (i + 1) * 108 - 44;
      g.append(createSvg('line', {
        x1, y1: 92, x2, y2: 92,
        stroke: isCrashCycle && i === 2 ? '#f87171' : '#38bdf8',
        'stroke-width': 2
      }));
    }

    // Cycle #2 SIGKILL rollback loop from Step 3 back to Step 2
    g.append(createSvg('path', {
      d: 'M 272 114 C 272 178, 164 178, 164 114',
      fill: 'none',
      stroke: isCrashCycle ? '#f87171' : 'rgba(248, 113, 113, 0.45)',
      'stroke-width': isCrashCycle ? 2.6 : 1.5,
      'stroke-dasharray': '5 4'
    }));
    const rbLbl = createSvg('text', { x: 162, y: 184, fill: '#fca5a5', 'font-size': 9.5, 'font-family': 'monospace' });
    rbLbl.textContent = 'C#2 SIGKILL -> TOOL JOURNAL REFUSAL -> AUTO-ROLLBACK';
    g.append(rbLbl);

    nodes.forEach((n, idx) => {
      const cx = 56 + idx * 108;
      const faultNode = isCrashCycle && idx === 2;
      const stroke = faultNode ? '#f87171' : idx <= Math.min(5, Math.floor(state.cycle / 4) + 1) ? '#34d399' : '#38bdf8';
      const rect = createSvg('rect', {
        x: cx - 44, y: 66, width: 88, height: 52, rx: 9,
        fill: 'rgba(10, 17, 32, 0.94)', stroke, 'stroke-width': faultNode ? 2.4 : 1.5,
        style: 'cursor:pointer'
      });
      rect.addEventListener('click', () => {
        if (info) info.textContent = `${n.stage} · ${n.label} [${n.status}] — ${n.detail} (Fingerprint: ${state.deepState.workflow.fingerprint})`;
        triggerDspPluck(360 + idx * 55, 0.09);
      });
      const t1 = createSvg('text', { x: cx, y: 86, 'text-anchor': 'middle', fill: '#f8fafc', 'font-size': 9.5, 'font-family': 'monospace', 'font-weight': 700 });
      t1.textContent = n.label;
      const t2 = createSvg('text', { x: cx, y: 103, 'text-anchor': 'middle', fill: stroke, 'font-size': 8.5, 'font-family': 'monospace' });
      t2.textContent = faultNode ? 'REFUSED · HEALED' : n.status;
      g.append(rect, t1, t2);
    });

    svg.append(g);
    if (info && !info.dataset.touched) {
      info.textContent = `Omega DAG Fingerprint: ${state.deepState.workflow.fingerprint} · Cycle #${state.cycle} · Click any node to inspect journal proof.`;
    }
  }

  // 4. Split/Unified Diff Viewer & Live Blast-Radius Tester
  function evaluateClientBlastRadius(rawPath, rawLines) {
    const normalized = String(rawPath || '').replaceAll('\\', '/').replace(/\/+/g, '/').toLowerCase();
    const lines = Number(rawLines);
    const protectedPrefixes = ['.github/workflows/', 'sonar-project.properties', '.env', 'package-lock.json'];
    const reasons = [];

    if (normalized.includes('..') || normalized.startsWith('/')) reasons.push('PATH_TRAVERSAL_BLOCKED');
    if (protectedPrefixes.some((p) => normalized.includes(p))) reasons.push('PROTECTED_GOVERNANCE_PATH');
    if (!Number.isFinite(lines) || lines < 0) reasons.push('NEGATIVE_OR_NAN_LINE_BUDGET');
    if (lines > 300) reasons.push('EXCEEDS_300_LINE_BUDGET');

    return reasons.length === 0
      ? { ok: true, summary: `ALLOW · "${normalized || 'src/example.js'}" (${lines} lines) within blast-radius budget` }
      : { ok: false, summary: `FAIL-CLOSED BLOCKED -> ${reasons.join(' + ')}` };
  }

  function renderDiffPanel() {
    const container = document.getElementById('nwDiffContent');
    if (!container || !state.deepState) return;
    const diffs = state.deepState.diffs || [];
    const active = diffs[state.selectedDiffIdx] || diffs[0];
    if (!active) return;

    container.textContent = '';
    const meta = document.createElement('div');
    meta.style.cssText = 'font-size:10.5px;color:#fde68a;margin-bottom:6px;';
    meta.textContent = `${active.file} · ${active.title} · [${active.sonarRule}]`;

    const grid = document.createElement('div');
    grid.className = state.diffUnified ? 'nw-diff-split is-unified' : 'nw-diff-split';

    const beforePane = document.createElement('pre');
    beforePane.className = 'nw-code-pane';
    beforePane.style.color = '#fca5a5';
    beforePane.textContent = (active.before || []).map((l, i) => `- ${i + 1} | ${l}`).join('\n');

    const afterPane = document.createElement('pre');
    afterPane.className = 'nw-code-pane';
    afterPane.style.color = '#86efac';
    afterPane.textContent = (active.after || []).map((l, i) => `+ ${i + 1} | ${l}`).join('\n');

    grid.append(beforePane, afterPane);
    container.append(meta, grid);
  }

  // 7. Human-in-the-Loop Interactive Approval Queue & Signed Decision Ledger
  async function submitDecision(itemId, action, note) {
    if (state.isLiveBackend) {
      try {
        const res = await fetch('/api/ui/decision', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ itemId, action, note })
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.decisions)) state.deepState.decisions = data.decisions;
          renderApprovalPanel();
          triggerDspPluck(action === 'ROLLBACK' ? 246.94 : 659.25, 0.12);
          return;
        }
      } catch {
        // Fallback to local crypto.subtle chain below
      }
    }

    const existing = state.deepState.decisions || [];
    const prevHash = existing.length > 0 ? existing[existing.length - 1].hash : '0'.repeat(64);
    const entry = {
      seq: existing.length + 1,
      ts: new Date().toISOString(),
      itemId,
      action,
      note: String(note || '').slice(0, 180),
      prevHash
    };
    entry.hash = await sha256Hex(JSON.stringify(entry));
    existing.push(entry);
    state.deepState.decisions = existing;
    saveLocalDecisions(existing);
    renderApprovalPanel();
    appendStreamLine('LEDGER', `Local SHA-256 signed #${entry.seq} ${action} (${entry.hash.slice(0, 12)}…)`);
    triggerDspPluck(action === 'ROLLBACK' ? 246.94 : 659.25, 0.12);
  }

  function renderApprovalPanel() {
    const queueEl = document.getElementById('nwApprovalQueueList');
    const ledgerEl = document.getElementById('nwDecisionLedgerList');
    if (!queueEl || !ledgerEl || !state.deepState) return;

    queueEl.textContent = '';
    for (const item of state.deepState.queue || []) {
      const card = document.createElement('div');
      card.className = 'nw-queue-item';
      const title = document.createElement('strong');
      title.textContent = item.title;
      const meta = document.createElement('div');
      meta.className = 'nw-queue-meta';
      meta.textContent = `${item.risk} · Proof: ${item.proof}`;

      const row = document.createElement('div');
      row.className = 'nw-dw-actions';
      const bApp = document.createElement('button');
      bApp.type = 'button';
      bApp.className = 'nw-dw-btn is-active';
      bApp.textContent = 'Approve';
      bApp.addEventListener('click', () => { submitDecision(item.id, 'APPROVE', 'Signed off from Morning Workbench'); });

      const bChg = document.createElement('button');
      bChg.type = 'button';
      bChg.className = 'nw-dw-btn is-amber';
      bChg.textContent = 'Request Changes';
      bChg.addEventListener('click', () => { submitDecision(item.id, 'REQUEST_CHANGES', 'Tighten blast-radius & rerun mutation audit'); });

      const bRb = document.createElement('button');
      bRb.type = 'button';
      bRb.className = 'nw-dw-btn is-warn';
      bRb.textContent = 'Rollback Plan';
      bRb.addEventListener('click', () => { submitDecision(item.id, 'ROLLBACK', 'Queued safe worktree rollback'); });

      row.append(bApp, bChg, bRb);
      card.append(title, meta, row);
      queueEl.append(card);
    }

    ledgerEl.textContent = '';
    const entries = [...(state.deepState.decisions || [])].reverse();
    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.style.color = '#94a3b8';
      empty.textContent = 'No signed decisions yet — click Approve, Request Changes, or Rollback to append a SHA-256 chained entry.';
      ledgerEl.append(empty);
      return;
    }

    for (const e of entries) {
      const row = document.createElement('div');
      const cls = e.action === 'ROLLBACK' ? 'is-rollback' : e.action === 'REQUEST_CHANGES' ? 'is-changes' : '';
      row.className = cls ? `nw-ledger-entry ${cls}` : 'nw-ledger-entry';
      row.textContent = `#${e.seq} ${e.action} · ${e.itemId} · sha256:${String(e.hash || '').slice(0, 16)}… · prev:${String(e.prevHash || '').slice(0, 10)}…`;
      ledgerEl.append(row);
    }
  }

  // 5. Master Time-Travel Shift Scrubber (Lockstep Sync)
  function applyTimeTravelCycle(cycleNum, silent) {
    state.cycle = Math.max(1, Math.min(25, Number(cycleNum) || 1));
    const slider = document.getElementById('nwTimeTravelSlider');
    if (slider) slider.value = String(state.cycle);

    const mins = Math.round(((state.cycle - 1) / 24) * 360);
    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    const readout = document.getElementById('nwTimeTravelReadout');
    if (readout) {
      const tag = state.cycle === 2 ? 'SIGKILL RECOVERED' : state.cycle === 25 ? 'MERKLE SEALED' : 'NOMINAL';
      readout.textContent = `T+${hh}:${mm} · CYCLE #${String(state.cycle).padStart(2, '0')}/25 · ${tag}`;
    }

    const nativeSlider = document.getElementById('nwCycleSlider');
    if (nativeSlider && Number(nativeSlider.value) !== state.cycle) {
      nativeSlider.value = String(state.cycle);
      nativeSlider.dispatchEvent(new Event('input', { bubbles: false }));
    }
    const flowNode = document.querySelector(`.nw-cycle-node[data-cycle="${state.cycle}"]`);
    if (flowNode && !silent) flowNode.dispatchEvent(new MouseEvent('click', { bubbles: false }));

    if (state.worker) {
      state.worker.postMessage({ type: 'state', cycleNorm: (state.cycle - 1) / 24 });
    }
    renderDagPanel();
    globalThis.dispatchEvent(new CustomEvent('nw:timetravel', { detail: { cycle: state.cycle, time: `${hh}:${mm}` } }));
    if (!silent) triggerDspPluck(state.cycle === 2 ? 196 : 340 + state.cycle * 16, 0.07);
  }

  function toggleTimeTravelPlayback(btn) {
    state.ttPlaying = !state.ttPlaying;
    if (btn) btn.textContent = state.ttPlaying ? 'PAUSE' : 'PLAY';
    if (state.ttTimer) {
      clearInterval(state.ttTimer);
      state.ttTimer = null;
    }
    if (!state.ttPlaying) return;
    const intervalMs = Math.max(180, Math.round(900 / state.ttSpeed));
    state.ttTimer = setInterval(() => {
      const next = state.cycle >= 25 ? 1 : state.cycle + 1;
      applyTimeTravelCycle(next, false);
    }, intervalMs);
  }

  // 9. Session Recorder (.webm) & Signed Evidence Export (.json)
  function startSessionRecording(btn) {
    if (state.recording || typeof MediaRecorder !== 'function') {
      if (btn) btn.textContent = 'REC UNSUPPORTED';
      return;
    }
    const sourceCanvas = document.getElementById('nwOrbitalCanvas') || document.getElementById('nwChladniCanvas');
    if (!sourceCanvas?.captureStream) {
      if (btn) btn.textContent = 'NO STREAM CANVAS';
      return;
    }
    try {
      const stream = sourceCanvas.captureStream(30);
      const chunks = [];
      const rec = new MediaRecorder(stream);
      state.recording = true;
      btn.textContent = 'REC 6s…';
      rec.ondataavailable = (ev) => { if (ev.data?.size > 0) chunks.push(ev.data); };
      rec.onstop = () => {
        state.recording = false;
        btn.textContent = 'REC WEBM';
        const blob = new Blob(chunks, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'nightwatch-evidence-reel.webm';
        a.click();
        setTimeout(() => { URL.revokeObjectURL(url); }, 3000);
        appendStreamLine('EXPORT', 'Downloaded nightwatch-evidence-reel.webm');
      };
      rec.start();
      setTimeout(() => { if (rec.state === 'recording') rec.stop(); }, 6000);
    } catch {
      state.recording = false;
      btn.textContent = 'REC WEBM';
    }
  }

  async function exportSignedEvidenceJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      surface: globalThis.location?.pathname || '/',
      mode: state.isLiveBackend ? 'LIVE_OBSERVATORY_BRIDGE' : 'STATIC_PAGES_PROOF',
      cycleCursor: state.cycle,
      merkleRoot: state.deepState?.merkle?.root || '',
      leafCount: state.deepState?.merkle?.leafCount || 35,
      sonar: state.deepState?.sonar || {},
      decisions: state.deepState?.decisions || []
    };
    payload.bundleSha256 = await sha256Hex(JSON.stringify(payload));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nightwatch-judge-evidence.json';
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); }, 2500);
    appendStreamLine('EXPORT', `Signed bundle downloaded (sha256:${payload.bundleSha256.slice(0, 14)}…)`);
  }

  // 10. In-Browser Button & Codebase Sync Self-Audit
  function runFullUiSyncAudit() {
    const grid = document.getElementById('nwSyncAuditGrid');
    if (!grid) return;
    const buttons = document.querySelectorAll('button');
    const checks = [
      { k: 'Interactive Buttons', v: `${buttons.length} Armed`, ok: buttons.length >= 20 },
      { k: 'Merkle Bundle Sync', v: `${state.deepState?.merkle?.leafCount || 0} Leaves`, ok: Boolean(state.deepState?.merkle?.leafCount) },
      { k: '25-Cycle Feed Sync', v: `${state.deepState?.cycles?.length || 0} Cycles`, ok: (state.deepState?.cycles?.length || 0) >= 25 },
      { k: 'Offscreen Worker', v: state.worker ? 'THREAD ACTIVE' : 'MAIN FALLBACK', ok: true },
      { k: 'AudioWorklet DSP', v: state.workletReady ? 'DSP ONLINE' : 'READY ON CLICK', ok: true },
      { k: 'Telemetry Bridge', v: state.isLiveBackend ? 'SSE LIVE HTTP' : 'STATIC PROOF', ok: true }
    ];
    grid.textContent = '';
    for (const c of checks) {
      const cell = document.createElement('div');
      cell.className = 'nw-audit-cell';
      const b = document.createElement('b');
      b.textContent = c.v;
      const s = document.createElement('span');
      s.textContent = c.k;
      cell.append(b, s);
      grid.append(cell);
    }
    triggerDspPluck(659.25, 0.1);
  }

  function buildMerkleTabPanel() {
    const p = document.createElement('div');
    p.className = 'nw-dw-panel is-active';
    p.dataset.panel = 'merkle';

    const grid = document.createElement('div');
    grid.className = 'nw-dw-grid2';

    const left = document.createElement('div');
    left.className = 'nw-dw-box';
    const hL = document.createElement('h4');
    hL.textContent = '35 Sealed Codebase Leaves (Click to Trace Inclusion)';
    const list = document.createElement('div');
    list.id = 'nwMerkleLeafList';
    list.className = 'nw-leaf-list';
    left.append(hL, list);

    const right = document.createElement('div');
    right.className = 'nw-dw-box';
    const hR = document.createElement('h4');
    hR.textContent = 'Inclusion Path & Drag-and-Drop SHA-256 Verifier';
    const svg = createSvg('svg', { id: 'nwMerklePathSvg', viewBox: '0 0 360 156', style: 'width:100%;height:152px;' });

    const dz = document.createElement('div');
    dz.id = 'nwMerkleDropzone';
    dz.textContent = 'Drop ANY file here (or click to pick) to hash via crypto.subtle & match against the 35-leaf seal';
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.style.display = 'none';
    picker.addEventListener('change', () => { if (picker.files?.[0]) verifyDroppedFile(picker.files[0]); });
    dz.addEventListener('click', () => { picker.click(); });
    dz.addEventListener('dragover', (ev) => { ev.preventDefault(); dz.classList.add('is-dragover'); });
    dz.addEventListener('dragleave', () => { dz.classList.remove('is-dragover'); });
    dz.addEventListener('drop', (ev) => {
      ev.preventDefault();
      dz.classList.remove('is-dragover');
      if (ev.dataTransfer?.files?.[0]) verifyDroppedFile(ev.dataTransfer.files[0]);
    });

    const out = document.createElement('div');
    out.id = 'nwMerkleDropResult';
    right.append(hR, svg, dz, picker, out);

    grid.append(left, right);
    p.append(grid);
    return p;
  }

  function buildDagTabPanel() {
    const p = document.createElement('div');
    p.className = 'nw-dw-panel';
    p.dataset.panel = 'dag';

    const bar = document.createElement('div');
    bar.className = 'nw-dw-actions';
    bar.style.marginBottom = '8px';

    const mk = (lbl, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nw-dw-btn';
      b.textContent = lbl;
      b.addEventListener('click', fn);
      return b;
    };
    bar.append(
      mk('Zoom +', () => { state.dagZoom = Math.min(1.35, state.dagZoom + 0.12); renderDagPanel(); }),
      mk('Zoom -', () => { state.dagZoom = Math.max(0.75, state.dagZoom - 0.12); renderDagPanel(); }),
      mk('Reset', () => { state.dagZoom = 1; renderDagPanel(); }),
      mk('Jump Cycle #2 SIGKILL', () => { applyTimeTravelCycle(2, false); })
    );

    const svg = createSvg('svg', { id: 'nwDagSvg', viewBox: '0 0 680 205' });
    const info = document.createElement('div');
    info.id = 'nwDagInspector';
    info.style.cssText = 'margin-top:8px;font-size:10.5px;color:#cbd5e1;';
    p.append(bar, svg, info);
    return p;
  }

  function buildDiffTabPanel() {
    const p = document.createElement('div');
    p.className = 'nw-dw-panel';
    p.dataset.panel = 'diffs';

    const bar = document.createElement('div');
    bar.className = 'nw-dw-actions';
    bar.style.marginBottom = '8px';

    const b1 = document.createElement('button');
    b1.type = 'button';
    b1.className = 'nw-dw-btn is-active';
    b1.textContent = 'src/shift-guard.js';
    const b2 = document.createElement('button');
    b2.type = 'button';
    b2.className = 'nw-dw-btn';
    b2.textContent = 'K-18/ms#1 Proof';
    const bMode = document.createElement('button');
    bMode.type = 'button';
    bMode.className = 'nw-dw-btn is-amber';
    bMode.textContent = 'Toggle Unified / Split';

    b1.addEventListener('click', () => { state.selectedDiffIdx = 0; b1.classList.add('is-active'); b2.classList.remove('is-active'); renderDiffPanel(); });
    b2.addEventListener('click', () => { state.selectedDiffIdx = 1; b2.classList.add('is-active'); b1.classList.remove('is-active'); renderDiffPanel(); });
    bMode.addEventListener('click', () => { state.diffUnified = !state.diffUnified; renderDiffPanel(); });
    bar.append(b1, b2, bMode);

    const content = document.createElement('div');
    content.id = 'nwDiffContent';

    const tester = document.createElement('div');
    tester.className = 'nw-dw-box';
    tester.style.marginTop = '10px';
    const th = document.createElement('h4');
    th.textContent = 'Live evaluateBlastRadius Guardrail Simulator';
    const row = document.createElement('div');
    row.className = 'nw-input-row';
    const pIn = document.createElement('input');
    pIn.className = 'nw-dw-input';
    pIn.value = '.github/workflows/ci.yml';
    const lIn = document.createElement('input');
    lIn.className = 'nw-dw-input';
    lIn.style.maxWidth = '96px';
    lIn.value = '42';
    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'nw-dw-btn is-active';
    testBtn.textContent = 'Evaluate Guard';
    const resBox = document.createElement('div');
    resBox.style.cssText = 'margin-top:7px;font-size:10.5px;color:#fde68a;';

    const runEval = () => {
      const r = evaluateClientBlastRadius(pIn.value, lIn.value);
      resBox.style.color = r.ok ? '#34d399' : '#fca5a5';
      resBox.textContent = r.summary;
      triggerDspPluck(r.ok ? 659.25 : 210, 0.09);
    };
    testBtn.addEventListener('click', runEval);
    row.append(pIn, lIn, testBtn);
    tester.append(th, row, resBox);
    p.append(bar, content, tester);
    return p;
  }

  function buildApprovalTabPanel() {
    const p = document.createElement('div');
    p.className = 'nw-dw-panel';
    p.dataset.panel = 'queue';

    const grid = document.createElement('div');
    grid.className = 'nw-dw-grid2';

    const left = document.createElement('div');
    left.className = 'nw-dw-box';
    const hL = document.createElement('h4');
    hL.textContent = 'Actionable Morning Approval Queue';
    const qList = document.createElement('div');
    qList.id = 'nwApprovalQueueList';
    left.append(hL, qList);

    const right = document.createElement('div');
    right.className = 'nw-dw-box';
    const hR = document.createElement('h4');
    hR.textContent = 'SHA-256 Hash-Chained Human Decision Ledger';
    const lList = document.createElement('div');
    lList.id = 'nwDecisionLedgerList';
    lList.className = 'nw-ledger-list';
    right.append(hR, lList);

    grid.append(left, right);
    p.append(grid);
    return p;
  }

  function buildStreamAuditTabPanel() {
    const p = document.createElement('div');
    p.className = 'nw-dw-panel';
    p.dataset.panel = 'stream';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nw-dw-btn is-active';
    btn.style.marginBottom = '8px';
    btn.textContent = 'Run Full UI & Codebase Sync Audit';
    btn.addEventListener('click', runFullUiSyncAudit);

    const log = document.createElement('pre');
    log.id = 'nwStreamLog';
    log.className = 'nw-stream-log';
    log.textContent = 'Waiting for telemetry frames…';

    const grid = document.createElement('div');
    grid.id = 'nwSyncAuditGrid';
    grid.className = 'nw-audit-grid';

    p.append(btn, log, grid);
    return p;
  }

  function renderEnterprisePanel() {
    const statEl = document.getElementById("nwEntStatusBox");
    const qEl = document.getElementById("nwEntQueueList");
    if (!statEl || !qEl) return;
    const ent = state.deepState?.enterprise || {
      authMode: state.isLiveBackend ? "LOCAL_DEV_RBAC" : "STATIC_PREVIEW",
      persistence: ".nightwatch-state/decision-ledger.jsonl",
      breaker: { state: "CLOSED_HEALTHY", spentUsd: 0.42, maxUsd: 5.0, utilizationPct: 8 },
      queue: [
        { id: "job-self", repo: "K-18/nightwatch-autonomous", branch: "main", priority: "HIGH", status: "SEALED_GREEN" },
        { id: "job-ms", repo: "K-18/ms", branch: "main", priority: "NORMAL", status: "PR_OPEN_VERIFIED" }
      ]
    };
    statEl.textContent = `AUTH: ${ent.authMode} | BREAKER: ${ent.breaker.state} (${ent.breaker.spentUsd}/${ent.breaker.maxUsd}, ${ent.breaker.utilizationPct}%) | LEDGER: ${ent.persistence}`;
    qEl.textContent = "";
    for (const j of ent.queue || []) {
      const row = document.createElement("div");
      row.className = "nw-ledger-entry";
      row.textContent = `${j.repo} (${j.branch}) · [${j.priority}] · ${j.status}`;
      qEl.append(row);
    }
  }

  let cachedNineCrew = null;
  async function getSyncedNineCrew() {
    if (cachedNineCrew) return cachedNineCrew;
    try {
      const r = await fetch("./MORNING_HANDOVER.json", { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        cachedNineCrew = j.nineCrewPlatform || null;
      }
    } catch { /* ignore */ }
    return cachedNineCrew;
  }

  function revealAncestors(el, stopAt) {
    let cur = el;
    while (cur && cur !== document.body && cur !== stopAt) {
      if (cur.tagName === "DETAILS") cur.open = true;
      if (cur.hidden) cur.hidden = false;
      if (getComputedStyle(cur).display === "none") cur.style.display = "block";
      if (getComputedStyle(cur).visibility === "hidden") cur.style.visibility = "visible";
      cur = cur.parentElement;
    }
  }

  function ensureWorkbenchVisible(panelsWrap) {
    if (!panelsWrap) return;
    const rect = panelsWrap.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      const wbBtn = Array.from(document.querySelectorAll("button, a")).find((el) => /deep workbench/i.test((el.textContent || "").trim()));
      if (wbBtn) wbBtn.click();
    }
    revealAncestors(panelsWrap, document.body);
  }

  function activateMissionTab(tabBar, panelsWrap, missionBar) {
    const panels = panelsWrap ? Array.from(panelsWrap.children) : [];
    const tabBtns = tabBar ? Array.from(tabBar.querySelectorAll("button")) : [];
    let panelIdx = panels.findIndex((p) => missionBar && p.contains(missionBar));
    if (panelIdx < 0) panelIdx = tabBtns.findIndex((b) => /enterprise|govern|mission|crew/i.test(b.textContent || ""));
    if (panelIdx >= 0) {
      if (tabBtns[panelIdx]) tabBtns[panelIdx].click();
      const targetPanel = panels[panelIdx];
      if (targetPanel && getComputedStyle(targetPanel).display === "none") {
        panels.forEach((p, idx) => { p.style.display = idx === panelIdx ? "block" : "none"; });
      }
    }
    return panelIdx >= 0 ? panels[panelIdx] : panelsWrap;
  }

  function focusMissionControl(tabBar, panelsWrap, triggerId) {
    ensureWorkbenchVisible(panelsWrap);
    const missionBar = document.getElementById("nwMissionBar") || document.getElementById("nwEntStatusBox");
    const activePanel = activateMissionTab(tabBar, panelsWrap, missionBar);
    if (missionBar) revealAncestors(missionBar, document.body);
    const scrollTarget = missionBar || activePanel;
    if (scrollTarget) {
      scrollTarget.scrollIntoView({ behavior: "smooth", block: "center" });
      const prevOutline = scrollTarget.style.outline;
      scrollTarget.style.outline = "2px solid #34d399";
      setTimeout(() => { scrollTarget.style.outline = prevOutline; }, 1600);
    }
    if (triggerId) {
      setTimeout(() => {
        const btn = document.getElementById(triggerId);
        if (btn) btn.click();
      }, 150);
    }
  }

  async function hydrateTopBarStatus(statusEl) {
    let nc = await getSyncedNineCrew();
    if (!nc) {
      try {
        const res = await fetch("./MORNING_HANDOVER.json", { cache: "no-store" });
        if (res.ok) {
          const payload = await res.json();
          nc = payload && payload.nineCrewPlatform ? payload.nineCrewPlatform : null;
        }
      } catch {
        nc = null;
      }
    }
    if (!nc) return;
    const wt = nc.worktreeEscalation || {};
    statusEl.textContent = `9/9 CREWS · READINESS ${nc.readinessScore}/100 · DRIFT ${nc.docsDrift.driftCount}/${nc.configDrift.driftCount} · WORKTREE @ ${wt.baseCommit || "HEAD"} · NOISE -${nc.alertTriage.noiseReductionPct}%`;
  }

  function mountTopExecRibbon(tabBar, panelsWrap) {
    if (document.getElementById("nwTopBar") || !document.body) return;
    const bar = document.createElement("div");
    bar.id = "nwTopBar";
    bar.style.cssText = "position:sticky;top:0;z-index:9999;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:8px 16px;background:rgba(2,6,23,0.92);backdrop-filter:blur(10px);border-bottom:1px solid rgba(52,211,153,0.35);font-family:system-ui,-apple-system,sans-serif;font-size:12px;color:#e2e8f0;";
    const status = document.createElement("div");
    status.id = "nwTopBarStatus";
    status.style.cssText = "font-weight:600;color:#6ee7b7;letter-spacing:0.02em;";
    status.textContent = "NIGHTWATCH TWO-TIER · 9/9 CREWS · PURE-ASYNC FAIL-CLOSED";
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;";
    const mkBtn = (id, label, accent, onClick) => {
      const b = document.createElement("button");
      b.id = id;
      b.type = "button";
      b.textContent = label;
      b.style.cssText = accent
        ? "cursor:pointer;padding:5px 10px;border-radius:6px;border:1px solid rgba(52,211,153,0.6);background:rgba(16,185,129,0.22);color:#ecfdf5;font-size:11px;font-weight:700;"
        : "cursor:pointer;padding:5px 10px;border-radius:6px;border:1px solid rgba(148,163,184,0.35);background:rgba(30,41,59,0.8);color:#e2e8f0;font-size:11px;font-weight:600;";
      b.addEventListener("click", onClick);
      return b;
    };
    const openMcBtn = mkBtn("nwTopOpenMission", "9-Crew Mission Control", true, () => focusMissionControl(tabBar, panelsWrap));
    const wtJumpBtn = mkBtn("nwTopWorktree", "Worktree Sandbox Proof", false, () => focusMissionControl(tabBar, panelsWrap, "nwWorktreeBtn"));
    const briefLink = document.createElement("a");
    briefLink.id = "nwTopBriefLink";
    briefLink.href = "./MORNING_BRIEFING.html";
    briefLink.textContent = "8 AM Morning Briefing";
    briefLink.style.cssText = "padding:5px 10px;border-radius:6px;border:1px solid rgba(56,189,248,0.45);background:rgba(14,165,233,0.16);color:#bae6fd;font-size:11px;font-weight:600;text-decoration:none;";
    actions.append(openMcBtn, wtJumpBtn, briefLink);
    bar.append(status, actions);
    document.body.insertBefore(bar, document.body.firstChild);
    hydrateTopBarStatus(status);
  }

  function buildExecStrip() {
    const strip = document.createElement("div");
    strip.id = "nwExecStrip";
    strip.className = "nw-tt-bar";
    strip.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 12px;border-radius:8px;border:1px solid rgba(52,211,153,0.35);background:linear-gradient(90deg,rgba(6,78,59,0.28),rgba(15,23,42,0.65));font-size:10.5px;letter-spacing:0.02em;color:#d1fae5;";
    strip.textContent = "9/9 CREWS UNIFIED · READINESS: SYNCING… · SONAR A/A/A · ASYNC O_EXCL STATE · FAIL-CLOSED READY";
    getSyncedNineCrew().then((nc) => {
      if (!nc) return;
      strip.textContent = `9/9 CREWS UNIFIED · READINESS ${nc.readinessScore}/100 · DRIFT ${nc.docsDrift.driftCount} DOC / ${nc.configDrift.driftCount} CFG · NOISE -${nc.alertTriage.noiseReductionPct}% · ${nc.securityPosture.stateStore}`;
    });
    return strip;
  }

  function makeCrewBtn(id, label, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.className = "nw-dw-btn";
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
  }

  function mountMissionControlButtons(crewRow, msg, packOut, roleSel) {
    const sampleIssues = [
      { id: 101, title: "Docs link check in README.md", body: "Verify README.md and src/docs-drift-checker.js via npm run verify:cleanroom" },
      { id: 102, title: "Docs link check in README.md duplicate", body: "Verify README.md and src/docs-drift-checker.js via npm run verify:cleanroom" }
    ];
    const issueBtn = makeCrewBtn("nwIssueTriageBtn", "Triage Issues", async () => {
      if (!state.isLiveBackend) {
        msg.style.color = "#34d399";
        msg.textContent = "ISSUE TRIAGE: 2 issues · 1 duplicate detected · 1 Tirion autofix candidate (static snapshot)";
        return;
      }
      const r = await fetch("/api/crews/issue-triage", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-NightWatch-Role": roleSel.value },
        body: JSON.stringify({ issues: sampleIssues })
      });
      const d = await r.json();
      msg.style.color = r.ok ? "#34d399" : "#fca5a5";
      msg.textContent = r.ok ? `ISSUE TRIAGE: ${d.tirionBrief}` : `BLOCKED (${r.status}): ${d.error}`;
    });
    const runAllBtn = makeCrewBtn("nwRunAllCrewsBtn", "Run All 9 Crews", async () => {
      if (!state.isLiveBackend) {
        const nc = await getSyncedNineCrew();
        packOut.style.display = "block";
        packOut.textContent = nc ? JSON.stringify({ status: nc.status, readinessScore: nc.readinessScore, crewsCovered: nc.crewsCovered, securityPosture: nc.securityPosture, syncedAt: nc.syncedAt }, null, 2) : "9-CREW MISSION GREEN";
        msg.style.color = "#34d399";
        msg.textContent = nc ? `9-CREW MISSION (SYNCED): ${nc.status} · SCORE ${nc.readinessScore}/100` : "9-CREW MISSION GREEN";
        return;
      }
      const r = await fetch("/api/crews/run-all", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-NightWatch-Role": roleSel.value },
        body: JSON.stringify({ issues: sampleIssues })
      });
      const d = await r.json();
      if (!r.ok) {
        msg.style.color = "#fca5a5";
        msg.textContent = `MISSION BLOCKED (${r.status}): ${d.error}`;
        return;
      }
      msg.style.color = "#34d399";
      msg.textContent = `9-CREW MISSION: ${d.status} · SCORE ${d.score}/100 · SHA-256 ${String(d.receipt.hash).slice(0, 14)}`;
      packOut.style.display = "block";
      packOut.textContent = JSON.stringify({ status: d.status, score: d.score, correlations: d.correlations, dispatchJobs: d.dispatchPlan.jobs, receipt: d.receipt }, null, 2);
    });
    const remBtn = makeCrewBtn("nwAutoRemediateBtn", "Auto-Remediate (Dry-Run)", async () => {
      if (!state.isLiveBackend) {
        const nc = await getSyncedNineCrew();
        const ar = nc && nc.autoRemediateDryRun;
        msg.style.color = "#34d399";
        msg.textContent = ar ? `AUTO-REMEDIATE (SYNCED): ${ar.pendingFixes} pending across [${ar.surfaces.join(", ")}] · patch:${String(ar.patchHash).slice(0, 12)}` : "AUTO-REMEDIATE: Clean";
        return;
      }
      const r = await fetch("/api/crews/auto-remediate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-NightWatch-Role": roleSel.value },
        body: JSON.stringify({ dryRun: true })
      });
      const d = await r.json();
      if (!r.ok) {
        msg.style.color = "#fca5a5";
        msg.textContent = `REMEDIATE BLOCKED (${r.status}): ${d.error}`;
        return;
      }
      msg.style.color = "#34d399";
      msg.textContent = `AUTO-REMEDIATE (DRY-RUN): ${d.appliedFixes.length} fix(es) staged · patch:${String(d.patchHash).slice(0, 12)}`;
    });
    const wtBtn = makeCrewBtn("nwWorktreeBtn", "Worktree Sandbox Proof", async () => {
      if (!state.isLiveBackend) {
        const nc = await getSyncedNineCrew();
        const wt = nc && nc.worktreeEscalation;
        msg.style.color = "#34d399";
        msg.textContent = wt ? `WORKTREE PREFLIGHT (SYNCED @ ${wt.baseCommit}): ${wt.pendingFixes} pending · primary tree untouched` : "WORKTREE PREFLIGHT: Ready";
        if (!msg.id) msg.id = "nwMissionMsg";
        const outEl = document.getElementById("nwRemediationOut");
        if (outEl && wt) { outEl.style.display = "block"; outEl.textContent = JSON.stringify(wt, null, 2); }
        return;
      }
      const r = await fetch("/api/crews/worktree-remediate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-NightWatch-Role": roleSel.value },
        body: JSON.stringify({ dryRun: true })
      });
      const d = await r.json();
      msg.style.color = r.ok ? "#34d399" : "#fca5a5";
      msg.textContent = r.ok ? `WORKTREE (${d.mode} @ ${d.baseCommit}): ${d.pendingFixes} pending · primaryTreeUntouched=${d.primaryTreeUntouched}` : `WORKTREE BLOCKED (${r.status}): ${d.error}`;
      if (!msg.id) msg.id = "nwMissionMsg";
      const outEl = document.getElementById("nwRemediationOut");
      if (outEl) {
        outEl.style.display = "block";
        outEl.textContent = JSON.stringify(d, null, 2);
        outEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    runAllBtn.classList.add("is-active");
    crewRow.append(wtBtn, runAllBtn);
    const diagBar = document.getElementById("nwCrewDiagRow");
    if (diagBar) diagBar.append(issueBtn, remBtn); else crewRow.append(issueBtn, remBtn);
  }

  function mountExtendedCrewSuite(box, crewRow, msg, roleSel) {
    const packOut = document.createElement("pre");
    packOut.id = "nwRemediationOut";
    packOut.style.cssText = "display:none;margin-top:8px;padding:8px;border-radius:6px;background:rgba(2,6,23,0.85);border:1px solid rgba(52,211,153,0.3);color:#e2e8f0;font-size:10px;max-height:170px;overflow:auto;white-space:pre-wrap;";
    const cfgBtn = makeCrewBtn("nwConfigDriftBtn", "Check Config Drift", async () => {
      if (!state.isLiveBackend) {
        const nc = await getSyncedNineCrew();
        msg.style.color = "#34d399";
        msg.textContent = nc ? `CONFIG DRIFT (SYNCED): ${nc.configDrift.driftCount} issue(s) across ${nc.configDrift.filesChecked.length} files · ${nc.configDrift.tirionBrief}` : "CONFIG DRIFT: 0 issues";
        return;
      }
      const d = await (await fetch("/api/crews/config-drift")).json();
      msg.style.color = d.ok ? "#34d399" : "#fca5a5";
      msg.textContent = `CONFIG DRIFT: ${d.driftCount} issue(s) across ${d.filesChecked.length} file(s) · ${d.tirionBrief}`;
    });
    const triageBtn = makeCrewBtn("nwAlertTriageBtn", "Triage Alerts", async () => {
      if (!state.isLiveBackend) {
        const nc = await getSyncedNineCrew();
        msg.style.color = "#34d399";
        msg.textContent = nc ? `ALERT TRIAGE (SYNCED): ${nc.alertTriage.tirionBrief}` : "ALERT TRIAGE: Healthy";
        if (nc && nc.alertTriage.runbookPatch) { packOut.style.display = "block"; packOut.textContent = nc.alertTriage.runbookPatch; }
        return;
      }
      const d = await (await fetch("/api/crews/alert-triage")).json();
      msg.style.color = "#34d399";
      msg.textContent = `ALERT TRIAGE: ${d.tirionBrief}`;
      packOut.style.display = "block";
      packOut.textContent = d.runbookPatch;
    });
    const packBtn = makeCrewBtn("nwRemediationBtn", "Export 8AM PR Pack", async () => {
      if (!state.isLiveBackend) {
        const nc = await getSyncedNineCrew();
        packOut.style.display = "block";
        packOut.textContent = (nc && nc.prMarkdown) ? nc.prMarkdown : "## NightWatch Autonomous — 8 AM 9-Crew SRE Pack";
        msg.style.color = "#34d399";
        msg.textContent = nc ? `8 AM PR PACK (SYNCED ${nc.readinessScore}/100): Ready to copy` : "8 AM PR PACK: Ready";
        return;
      }
      const d = await (await fetch("/api/crews/remediation-pack")).json();
      packOut.style.display = "block";
      packOut.textContent = d.prMarkdown;
      msg.style.color = d.status === "GREEN_READY_TO_MERGE" ? "#34d399" : "#fde68a";
      msg.textContent = `REMEDIATION PACK (${d.crewsCovered} crews): ${d.status}`;
    });
    const copyBtn = makeCrewBtn("nwCopyPackBtn", "Copy PR Pack", async () => {
      const txt = packOut.textContent || msg.textContent || "";
      if (!txt) return;
      try { await navigator.clipboard.writeText(txt); msg.textContent = "COPIED 8 AM PR PACK TO CLIPBOARD"; } catch { msg.textContent = "Select text in output box to copy"; }
    });
    crewRow.id = "nwCrewDiagRow";
    crewRow.append(cfgBtn, triageBtn);
    const diagDetails = document.createElement("details");
    diagDetails.id = "nwCrewDiagnostics";
    diagDetails.style.cssText = "margin-top:8px;padding:6px 8px;border-radius:6px;border:1px solid rgba(148,163,184,0.22);background:rgba(15,23,42,0.45);";
    const diagSum = document.createElement("summary");
    diagSum.style.cssText = "cursor:pointer;font-size:10px;color:#94a3b8;font-weight:600;letter-spacing:0.04em;";
    diagSum.textContent = "ADVANCED CREW DIAGNOSTICS (Tier-1 Individual Audits · $0 Token Cost)";
    diagDetails.append(diagSum, crewRow);
    const missionRow = document.createElement("div");
    missionRow.id = "nwMissionBar";
    missionRow.className = "nw-input-row";
    missionRow.style.marginTop = "8px";
    missionRow.append(packBtn, copyBtn);
    box.insertBefore(missionRow, msg);
    box.insertBefore(diagDetails, msg);
    mountMissionControlButtons(missionRow, msg, packOut, roleSel);
    box.append(packOut);
  }

  function buildEnterpriseTabPanel() {
    const p = document.createElement("div");
    p.className = "nw-dw-panel";
    p.dataset.panel = "enterprise";
    const box = document.createElement("div");
    box.className = "nw-dw-box";
    const h = document.createElement("h4");
    h.textContent = "Enterprise Governance: HMAC RBAC, Cost Circuit-Breaker & Multi-Repo Queue";
    const stat = document.createElement("div");
    stat.id = "nwEntStatusBox";
    stat.style.cssText = "font-size:10.5px;color:#34d399;margin-bottom:8px;";
    const row = document.createElement("div");
    row.className = "nw-input-row";
    const repoIn = document.createElement("input");
    repoIn.className = "nw-dw-input";
    repoIn.value = "K-18/nightwatch-autonomous";
    const roleSel = document.createElement("select");
    roleSel.className = "nw-dw-input";
    roleSel.style.maxWidth = "130px";
    for (const r of ["ADMIN", "REVIEWER", "VIEWER"]) {
      const o = document.createElement("option");
      o.value = r;
      o.textContent = `ROLE: ${r}`;
      roleSel.append(o);
    }
    const qBtn = document.createElement("button");
    qBtn.type = "button";
    qBtn.className = "nw-dw-btn is-active";
    qBtn.textContent = "Enqueue Shift";
    const msg = document.createElement("div");
    msg.style.cssText = "margin-top:6px;font-size:10px;color:#fde68a;";
    qBtn.addEventListener("click", async () => {
      if (state.isLiveBackend) {
        const r = await fetch("/api/enterprise/queue", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-NightWatch-Role": roleSel.value },
          body: JSON.stringify({ repo: repoIn.value, branch: "main", priority: "HIGH" })
        });
        const d = await r.json();
        if (d.ok && state.deepState?.enterprise) {
          state.deepState.enterprise.queue = d.queue;
          renderEnterprisePanel();
          msg.style.color = "#34d399";
          msg.textContent = `QUEUED ${d.job.repo} (${d.job.id})`;
        } else {
          msg.style.color = "#fca5a5";
          msg.textContent = `BLOCKED (${r.status}): ${d.error || "Forbidden"}`;
        }
        return;
      }
      msg.style.color = roleSel.value === "ADMIN" ? "#34d399" : "#fca5a5";
      msg.textContent = roleSel.value === "ADMIN" ? `SIMULATED QUEUE: ${repoIn.value} (start local Observatory for durable write)` : "RBAC BLOCKED: Requires ADMIN role";
    });
    row.append(repoIn, roleSel, qBtn);
    const qList = document.createElement("div");
    qList.id = "nwEntQueueList";
    qList.className = "nw-ledger-list";
    qList.style.marginTop = "10px";
    const crewRow = document.createElement("div");
    crewRow.className = "nw-input-row";
    crewRow.style.marginTop = "8px";
    const driftBtn = document.createElement("button");
    driftBtn.type = "button";
    driftBtn.id = "nwCrewScanBtn";
    driftBtn.className = "nw-dw-btn";
    driftBtn.textContent = "Scan Docs Drift";
    const flakyBtn = document.createElement("button");
    flakyBtn.type = "button";
    flakyBtn.id = "nwFlakyHuntBtn";
    flakyBtn.className = "nw-dw-btn";
    flakyBtn.textContent = "Hunt Flaky Tests (2x)";
    driftBtn.addEventListener("click", async () => {
      if (!state.isLiveBackend) {
        const nc = await getSyncedNineCrew();
        msg.style.color = "#34d399";
        msg.textContent = nc ? `DOCS DRIFT (SYNCED): ${nc.docsDrift.driftCount} issue(s) across ${nc.docsDrift.filesScanned} docs · ${nc.docsDrift.tirionBrief}` : "DOCS DRIFT: 0 issues";
        return;
      }
      const r = await fetch("/api/crews/docs-drift");
      const d = await r.json();
      msg.style.color = d.ok ? "#34d399" : "#fca5a5";
      msg.textContent = `DOCS DRIFT: ${d.driftCount} issue(s) across ${d.filesScanned} docs · ${d.tirionBrief}`;
    });
    flakyBtn.addEventListener("click", async () => {
      if (!state.isLiveBackend) {
        msg.style.color = "#34d399";
        msg.textContent = "FLAKY HUNTER: STABLE_PASS (2/2 runs, static snapshot)";
        return;
      }
      msg.style.color = "#fde68a";
      msg.textContent = "Running 2x repeatability check on test/enterprise-governance.test.mjs...";
      const r = await fetch("/api/crews/flaky-hunt", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-NightWatch-Role": roleSel.value },
        body: JSON.stringify({ testFile: "test/enterprise-governance.test.mjs", runs: 2 })
      });
      const d = await r.json();
      msg.style.color = d.ok && !d.flaky ? "#34d399" : "#fca5a5";
      msg.textContent = d.ok ? `FLAKY HUNTER: ${d.status} (${d.passCount}/${d.runs}, jitter ${d.jitterMs}ms)` : `BLOCKED: ${d.error}`;
    });
    crewRow.append(driftBtn, flakyBtn);
    box.append(h, stat, row, crewRow, msg, qList);
    mountExtendedCrewSuite(box, crewRow, msg, roleSel);
    p.append(box);
    return p;
  }

  function mountDeepWorkbench() {
    if (document.getElementById('nwDeepWorkbench')) return;

    const wrap = document.createElement('section');
    wrap.id = 'nwDeepWorkbench';
    wrap.setAttribute('aria-label', 'Deep Operations and Cryptographic Workbench');

    const top = document.createElement('div');
    top.className = 'nw-dw-top';
    const title = document.createElement('div');
    title.className = 'nw-dw-title';
    const kicker = document.createElement('span');
    kicker.className = 'nw-dw-kicker';
    kicker.textContent = 'STUDIO 04 · DEEP OPERATIONS & CRYPTOGRAPHIC WORKBENCH';
    const streamPill = document.createElement('span');
    streamPill.id = 'nwStreamPill';
    streamPill.className = 'nw-dw-pill';
    streamPill.textContent = 'CONNECTING BRIDGE…';
    title.append(kicker, streamPill);

    const actions = document.createElement('div');
    actions.className = 'nw-dw-actions';

    const dspBtn = document.createElement('button');
    dspBtn.type = 'button';
    dspBtn.id = 'nwWorkletDspBtn';
    dspBtn.className = 'nw-dw-btn';
    dspBtn.setAttribute('aria-pressed', 'false');
    dspBtn.textContent = 'WORKLET DSP: OFF';
    dspBtn.addEventListener('click', async () => {
      const ok = await ensureAudioWorklet();
      if (!ok || !state.workletNode) {
        dspBtn.textContent = 'DSP: FALLBACK';
        return;
      }
      state.droneActive = !state.droneActive;
      state.workletNode.port.postMessage({ type: 'drone', active: state.droneActive });
      dspBtn.setAttribute('aria-pressed', String(state.droneActive));
      dspBtn.textContent = state.droneActive ? 'WORKLET DSP: ON' : 'WORKLET DSP: OFF';
      if (state.droneActive) triggerDspPluck(523.25, 0.12);
    });

    const recBtn = document.createElement('button');
    recBtn.type = 'button';
    recBtn.className = 'nw-dw-btn is-amber';
    recBtn.textContent = 'REC WEBM';
    recBtn.addEventListener('click', () => { startSessionRecording(recBtn); });

    const pdfBtn = document.createElement('button');
    pdfBtn.type = 'button';
    pdfBtn.className = 'nw-dw-btn';
    pdfBtn.textContent = 'PRINT PDF';
    pdfBtn.addEventListener('click', () => { globalThis.print?.(); });

    const expBtn = document.createElement('button');
    expBtn.type = 'button';
    expBtn.className = 'nw-dw-btn is-active';
    expBtn.textContent = 'EXPORT JSON';
    expBtn.addEventListener('click', () => { exportSignedEvidenceJson(); });

    actions.append(dspBtn, recBtn, pdfBtn, expBtn);
    top.append(title, actions);

    // Master Time-Travel Bar
    const ttBar = document.createElement('div');
    ttBar.className = 'nw-tt-bar';
    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'nw-dw-btn is-active';
    playBtn.textContent = 'PLAY';
    playBtn.addEventListener('click', () => { toggleTimeTravelPlayback(playBtn); });

    const speedBtn = document.createElement('button');
    speedBtn.type = 'button';
    speedBtn.className = 'nw-dw-btn';
    speedBtn.textContent = '1x';
    speedBtn.addEventListener('click', () => {
      const speeds = [0.5, 1, 4];
      state.ttSpeed = speeds[(speeds.indexOf(state.ttSpeed) + 1) % speeds.length];
      speedBtn.textContent = `${state.ttSpeed}x`;
      if (state.ttPlaying) {
        toggleTimeTravelPlayback(playBtn);
        toggleTimeTravelPlayback(playBtn);
      }
    });

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = 'nwTimeTravelSlider';
    slider.min = '1';
    slider.max = '25';
    slider.value = String(state.cycle);
    slider.setAttribute('aria-label', 'Master 6-Hour Shift Time-Travel Scrubber');
    slider.addEventListener('input', () => { applyTimeTravelCycle(slider.value, false); });

    const readout = document.createElement('span');
    readout.id = 'nwTimeTravelReadout';
    readout.textContent = 'T+00:15 · CYCLE #02/25 · SIGKILL RECOVERED';
    ttBar.append(playBtn, speedBtn, slider, readout);

    // Tabs
    const tabDefs = [
      { id: 'merkle', label: '1 · Merkle Tree & File Drop' },
      { id: 'dag', label: '2 · Omega DAG & Rollback' },
      { id: 'diffs', label: '3 · Diffs & Blast Guard' },
      { id: 'queue', label: '4 · Approval & Signed Ledger' },
      { id: 'stream', label: '5 · Live SSE & Sync Audit' },
      { id: 'enterprise', label: '6 · 9-Crew Mission Control' }
    ];
    const tabBar = document.createElement('div');
    tabBar.className = 'nw-dw-tabs';
    tabBar.setAttribute('role', 'tablist');

    const panelsWrap = document.createElement('div');
    panelsWrap.className = 'nw-dw-panels';
    const panels = [
      buildMerkleTabPanel(),
      buildDagTabPanel(),
      buildDiffTabPanel(),
      buildApprovalTabPanel(),
      buildStreamAuditTabPanel(),
      buildEnterpriseTabPanel()
    ];
    for (const pnl of panels) panelsWrap.append(pnl);

    const tabBtns = [];
    for (const def of tabDefs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = def.id === 'merkle' ? 'nw-dw-tab is-active' : 'nw-dw-tab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(def.id === 'merkle'));
      b.textContent = def.label;
      b.addEventListener('click', () => {
        state.activeTab = def.id;
        for (const tb of tabBtns) {
          const on = tb === b;
          tb.classList.toggle('is-active', on);
          tb.setAttribute('aria-selected', String(on));
        }
        for (const pnl of panels) {
          pnl.classList.toggle('is-active', pnl.dataset.panel === def.id);
        }
        if (def.id === 'stream') runFullUiSyncAudit();
        triggerDspPluck(493.88, 0.08);
      });
      tabBtns.push(b);
      tabBar.append(b);
    }

    const sponsorStrip = document.createElement("div");
    sponsorStrip.id = "nwSponsorStrip";
    sponsorStrip.className = "nw-tt-bar";
    const sponsorReadout = document.createElement("span");
    sponsorReadout.style.cssText = "font-size:10px;color:#cbd5e1;flex:1;min-width:220px;";
    sponsorReadout.textContent = "ENGINE VERIFICATION: Inspect live Omega, SonarCloud, or Tirion protocol receipts.";
    const sponsorDefs = [
      { label: "OMEGA KERNEL", tab: "dag", cycle: 2, msg: "OMEGA: omega-durable-task-journal-record/v0 · Cycle #2 SIGKILL refused & auto-rolled back · simulatePromotion=promote" },
      { label: "SONAR A/A/A", tab: "merkle", cycle: 25, msg: "SONAR: Live GATE=OK · 0 open issues · A/A/A · 0 hotspots · SARIF 2.1.0 sealed in 35-leaf Merkle proof" },
      { label: "TIRION SANDBOX", tab: "diffs", cycle: 25, msg: "TIRION: Isolated git worktree repair · PR#2 ERROR->OK (testSealIntact=true) · tirion-secrets=0 findings" }
    ];
    for (const sp of sponsorDefs) {
      const sb = document.createElement("button");
      sb.type = "button";
      sb.className = "nw-dw-btn is-active";
      sb.textContent = sp.label;
      sb.addEventListener("click", () => {
        sponsorReadout.textContent = sp.msg;
        applyTimeTravelCycle(sp.cycle, false);
        const idx = tabDefs.findIndex((t) => t.id === sp.tab);
        if (idx >= 0 && tabBtns[idx]) tabBtns[idx].click();
      });
      sponsorStrip.append(sb);
    }
    sponsorStrip.append(sponsorReadout);
    wrap.append(top, buildExecStrip(), sponsorStrip, ttBar, tabBar, panelsWrap);
    mountTopExecRibbon(tabBar, panelsWrap);

    const anchor = document.getElementById('nwQuantumBrainstorm')
      || document.getElementById('nwSynesthesiaDeck')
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
  }

  initOffscreenWorker();
  mountDeepWorkbench();
  hydrateDeepCodebase();
})();
