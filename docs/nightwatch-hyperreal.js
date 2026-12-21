/* NightWatch Autonomous — WebGL Spacetime Shader, Split-Flap Board, X-Ray CAD & Seal Forge */
(function initHyperrealLayer() {
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const state = {
    xrayActive: false,
    seed: 918273645,
    audioCtx: null,
    mouseX: 0.5,
    mouseY: 0.5,
    shockX: 0.5,
    shockY: 0.5,
    shockAge: 0,
    lastScrollY: 0,
    velSkew: 0,
    rafXray: false,
    forgeTimer: null
  };

  function nextUnit() {
    let x = state.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    state.seed = x >>> 0;
    return state.seed / 4294967295;
  }

  function playMechTick(freq, duration, volume) {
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
      osc.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 0.48), now + duration);
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + duration);
      osc.connect(gain);
      gain.connect(state.audioCtx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      return;
    }
  }

  function compileShader(gl, type, source) {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function initWebGLNebula() {
    if (reduced || document.getElementById('nwHyperShaderCanvas')) return;
    const canvas = document.createElement('canvas');
    canvas.id = 'nwHyperShaderCanvas';
    canvas.setAttribute('aria-hidden', 'true');
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) return;

    const vertSrc = [
      'attribute vec2 a_pos;',
      'void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }'
    ].join('\n');

    const fragSrc = [
      'precision mediump float;',
      'uniform vec2 u_res;',
      'uniform float u_time;',
      'uniform vec2 u_mouse;',
      'uniform float u_scroll;',
      'uniform vec3 u_shock;',
      'float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }',
      'float noise(vec2 p) {',
      '  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);',
      '  float a = hash(i); float b = hash(i + vec2(1.0, 0.0));',
      '  float c = hash(i + vec2(0.0, 1.0)); float d = hash(i + vec2(1.0, 1.0));',
      '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
      '}',
      'float fbm(vec2 p) {',
      '  float v = 0.0; float amp = 0.5; mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);',
      '  for (int i = 0; i < 4; i++) { v += amp * noise(p); p = rot * p * 2.02; amp *= 0.5; }',
      '  return v;',
      '}',
      'void main() {',
      '  vec2 uv = gl_FragCoord.xy / max(u_res, vec2(1.0));',
      '  float aspect = u_res.x / max(u_res.y, 1.0);',
      '  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);',
      '  vec2 dm = p - (u_mouse - 0.5) * vec2(aspect, 1.0);',
      '  float md = length(dm);',
      '  p -= dm * (0.022 / (md * md + 0.08));',
      '  vec2 q = vec2(fbm(p * 1.9 + vec2(u_time * 0.06, u_time * 0.04)), fbm(p * 1.9 + vec2(5.2 - u_time * 0.05, 1.3 + u_time * 0.05)));',
      '  float f = fbm(p * 2.1 + q * 1.65 + vec2(u_scroll * 0.8, -u_time * 0.04));',
      '  vec3 cNight = vec3(0.04, 0.14, 0.30);',
      '  vec3 cEmerald = vec3(0.05, 0.44, 0.35);',
      '  vec3 cViolet = vec3(0.28, 0.15, 0.48);',
      '  vec3 cDawn = vec3(0.88, 0.48, 0.09);',
      '  vec3 base = mix(cNight, cViolet, smoothstep(0.15, 0.85, q.x));',
      '  base = mix(base, cEmerald, smoothstep(0.38, 0.92, f));',
      '  vec3 col = mix(base, cDawn, smoothstep(0.32, 1.0, u_scroll) * smoothstep(0.24, 0.95, f));',
      '  float waveR = u_shock.z * 1.15;',
      '  vec2 sp = (uv - u_shock.xy) * vec2(aspect, 1.0);',
      '  float dr = (length(sp) - waveR) * 14.0;',
      '  float ring = exp(-(dr * dr)) * step(0.001, u_shock.z) * (1.0 - smoothstep(0.0, 1.4, u_shock.z));',
      '  col += vec3(0.42, 0.88, 1.0) * ring * 0.78;',
      '  float rim = smoothstep(0.42, 0.88, f) * 0.56;',
      '  gl_FragColor = vec4(col * (0.42 + rim), 1.0);',
      '}'
    ].join('\n');

    const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
    if (!vs || !fs) return;
    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, 'u_res');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');
    const uScroll = gl.getUniformLocation(prog, 'u_scroll');
    const uShock = gl.getUniformLocation(prog, 'u_shock');

    document.body.prepend(canvas);

    const resize = () => {
      const w = Math.min(960, Math.max(320, Math.floor((globalThis.innerWidth || 1200) * 0.5)));
      const h = Math.min(540, Math.max(200, Math.floor((globalThis.innerHeight || 800) * 0.5)));
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    };
    resize();
    globalThis.addEventListener('resize', resize, { passive: true });
    globalThis.addEventListener('pointermove', (ev) => {
      state.mouseX = ev.clientX / Math.max(1, globalThis.innerWidth || 1200);
      state.mouseY = 1 - ev.clientY / Math.max(1, globalThis.innerHeight || 800);
    }, { passive: true });
    globalThis.addEventListener('pointerdown', (ev) => {
      state.shockX = ev.clientX / Math.max(1, globalThis.innerWidth || 1200);
      state.shockY = 1 - ev.clientY / Math.max(1, globalThis.innerHeight || 800);
      state.shockAge = 0.01;
    }, { passive: true });

    const startMs = Date.now();
    const render = () => {
      if (!document.body.classList.contains('nw-calm-motion')) {
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - (globalThis.innerHeight || 800));
        const scrollRatio = Math.min(1, Math.max(0, globalThis.scrollY / maxScroll));
        if (state.shockAge > 0) {
          state.shockAge += 0.025;
          if (state.shockAge > 1.55) state.shockAge = 0;
        }
        gl.uniform2f(uRes, canvas.width, canvas.height);
        gl.uniform1f(uTime, (Date.now() - startMs) * 0.001);
        gl.uniform2f(uMouse, state.mouseX, state.mouseY);
        gl.uniform1f(uScroll, scrollRatio);
        gl.uniform3f(uShock, state.shockX, state.shockY, state.shockAge);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      globalThis.requestAnimationFrame(render);
    };
    globalThis.requestAnimationFrame(render);
  }

  function cascadeFlip(strip) {
    const tiles = [...strip.querySelectorAll('.nw-flap-unit')];
    tiles.forEach((tile, idx) => {
      setTimeout(() => {
        tile.classList.remove('is-flipping');
        globalThis.requestAnimationFrame(() => {
          tile.classList.add('is-flipping');
          playMechTick(320 + idx * 45, 0.045, 0.02);
        });
      }, idx * 55);
    });
  }

  function mountSplitFlapBoard() {
    if (document.getElementById('nwSplitFlapStrip')) return;
    const anchor = document.getElementById('nwOrbitalStage')
      || document.getElementById('morningReportShowcase')
      || document.querySelector('main');
    if (!anchor?.parentElement) return;

    const specs = [
      { label: 'Cycles', val: '25', tone: 'cyan' },
      { label: 'Merkle Leaves', val: '35', tone: 'green' },
      { label: 'Open Issues', val: '00', tone: 'green' },
      { label: 'Sonar Gate', val: 'A/A/A', tone: 'amber' },
      { label: 'Chaos Matrix', val: '5/5', tone: 'green' },
      { label: 'Unseeded Fix', val: '4/4', tone: 'cyan' },
      { label: 'Connectors', val: '5/5', tone: 'amber' }
    ];

    const strip = document.createElement('div');
    strip.id = 'nwSplitFlapStrip';
    strip.setAttribute('role', 'region');
    strip.setAttribute('aria-label', 'Shift Telemetry Departure Board (click to cascade flip)');
    strip.title = 'Click to cascade split-flap refresh';

    for (const s of specs) {
      const unit = document.createElement('div');
      unit.className = 'nw-flap-unit';
      unit.dataset.tone = s.tone;
      const val = document.createElement('span');
      val.className = 'nw-flap-val';
      val.textContent = s.val;
      const lbl = document.createElement('span');
      lbl.className = 'nw-flap-lbl';
      lbl.textContent = s.label;
      unit.append(val, lbl);
      strip.append(unit);
    }

    strip.addEventListener('click', () => { cascadeFlip(strip); });
    if (anchor.id === 'nwOrbitalStage') anchor.parentElement.insertBefore(strip, anchor);
    else anchor.prepend(strip);
    setTimeout(() => { cascadeFlip(strip); }, 420);
  }

  function renderXrayBoxes() {
    state.rafXray = false;
    const overlay = document.getElementById('nwXrayOverlay');
    if (!overlay || !state.xrayActive) return;
    overlay.textContent = '';

    const nodes = document.querySelectorAll('section, #nwOrbitalStage, #nwSplitFlapStrip, #nwAcousticStrip, #morningReportShowcase, #browserCryptoLab, #triEngineIntegrationsHub');
    const vw = globalThis.innerWidth || 1200;
    const vh = globalThis.innerHeight || 800;
    let count = 0;
    for (const el of nodes) {
      if (count >= 16) break;
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 28 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
      count += 1;
      const box = document.createElement('div');
      box.className = 'nw-xray-box';
      box.style.left = `${r.left.toFixed(0)}px`;
      box.style.top = `${r.top.toFixed(0)}px`;
      box.style.width = `${r.width.toFixed(0)}px`;
      box.style.height = `${r.height.toFixed(0)}px`;
      const tag = document.createElement('span');
      tag.className = 'nw-xray-tag';
      const idLbl = el.id ? `#${el.id}` : el.tagName.toLowerCase();
      tag.textContent = `${idLbl} · ${Math.round(r.width)}x${Math.round(r.height)}`;
      box.append(tag);
      overlay.append(box);
    }
  }

  function scheduleXrayRender() {
    if (!state.xrayActive || state.rafXray) return;
    state.rafXray = true;
    globalThis.requestAnimationFrame(renderXrayBoxes);
  }

  function toggleXrayMode(btn) {
    state.xrayActive = !state.xrayActive;
    document.body.classList.toggle('nw-xray-mode', state.xrayActive);
    const targetBtn = btn || document.getElementById('nwXrayToggleBtn');
    if (targetBtn) targetBtn.setAttribute('aria-pressed', String(state.xrayActive));
    playMechTick(state.xrayActive ? 920 : 420, 0.09, 0.032);
    if (state.xrayActive) {
      renderXrayBoxes();
    } else {
      const overlay = document.getElementById('nwXrayOverlay');
      if (overlay) overlay.textContent = '';
    }
  }

  function createSvgNode(tag, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function spawnSealEmbers() {
    const cx = (globalThis.innerWidth || 1200) * 0.5;
    const cy = (globalThis.innerHeight || 800) * 0.5;
    for (let i = 0; i < 18; i += 1) {
      const spark = document.createElement('span');
      spark.className = 'nw-ember-spark';
      const angle = (i / 18) * Math.PI * 2;
      const dist = 60 + nextUnit() * 68;
      spark.style.left = `${(cx + Math.cos(angle) * dist).toFixed(0)}px`;
      spark.style.top = `${(cy + Math.sin(angle) * dist).toFixed(0)}px`;
      spark.style.setProperty('--nw-dx', `${((nextUnit() - 0.5) * 90).toFixed(0)}px`);
      spark.style.animationDelay = `${(i * 0.04).toFixed(2)}s`;
      document.body.append(spark);
      setTimeout(() => { spark.remove(); }, 1800);
    }
  }

  function triggerSealForge() {
    document.getElementById('nwSealForgeBackdrop')?.remove();
    if (state.forgeTimer) {
      clearTimeout(state.forgeTimer);
      state.forgeTimer = null;
    }

    const backdrop = document.createElement('div');
    backdrop.id = 'nwSealForgeBackdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-label', 'Cryptographic Seal Forge Animation');

    const svg = createSvgNode('svg', { viewBox: '0 0 280 280', class: 'nw-seal-svg' });
    const rings = [
      { r: 122, stroke: '#fbbf24', width: 2, dash: 768, delay: '0s' },
      { r: 102, stroke: '#34d399', width: 1.8, dash: 642, delay: '0.16s' },
      { r: 78, stroke: '#38bdf8', width: 1.5, dash: 492, delay: '0.32s' }
    ];
    for (const rg of rings) {
      const c = createSvgNode('circle', {
        cx: 140, cy: 140, r: rg.r, stroke: rg.stroke, 'stroke-width': rg.width, class: 'nw-seal-ring'
      });
      c.style.setProperty('--nw-dash', String(rg.dash));
      c.style.animationDelay = rg.delay;
      svg.append(c);
    }

    const rotor = createSvgNode('g', { class: 'nw-seal-rotor' });
    for (let i = 0; i < 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      const r1 = i % 2 === 0 ? 86 : 92;
      const r2 = 100;
      rotor.append(createSvgNode('line', {
        x1: (140 + Math.cos(a) * r1).toFixed(1),
        y1: (140 + Math.sin(a) * r1).toFixed(1),
        x2: (140 + Math.cos(a) * r2).toFixed(1),
        y2: (140 + Math.sin(a) * r2).toFixed(1),
        stroke: '#fde68a',
        'stroke-width': i % 2 === 0 ? 1.8 : 1
      }));
    }
    svg.append(rotor);

    const t1 = createSvgNode('text', { x: 140, y: 136, 'text-anchor': 'middle', fill: '#fde68a', 'font-size': 19, 'font-family': 'monospace', 'font-weight': 700 });
    t1.textContent = '35 LEAVES';
    const t2 = createSvgNode('text', { x: 140, y: 158, 'text-anchor': 'middle', fill: '#34d399', 'font-size': 12, 'font-family': 'monospace', 'font-weight': 700 });
    t2.textContent = 'SEALED · A/A/A';
    svg.append(t1, t2);

    const cap = document.createElement('div');
    cap.className = 'nw-seal-caption';
    cap.textContent = 'NightWatch Evidence Bundle';
    const sub = document.createElement('div');
    sub.className = 'nw-seal-sub';
    sub.textContent = 'Click anywhere to dismiss';

    backdrop.append(svg, cap, sub);
    backdrop.addEventListener('click', () => { backdrop.remove(); });
    document.body.append(backdrop);

    playMechTick(523.25, 0.25, 0.045);
    setTimeout(() => { playMechTick(783.99, 0.28, 0.04); }, 180);
    if (!reduced) spawnSealEmbers();
    state.forgeTimer = setTimeout(() => { backdrop.remove(); }, 3200);
  }

  function initScrollVelocityPhysics() {
    if (reduced) return;
    state.lastScrollY = globalThis.scrollY || 0;
    const targets = [...document.querySelectorAll('.nw-tilt-card, #nwSplitFlapStrip, #nwOrbitalStage')];
    if (targets.length === 0) return;

    const tick = () => {
      const y = globalThis.scrollY || 0;
      const dy = y - state.lastScrollY;
      state.lastScrollY = y;
      const desired = Math.max(-1.6, Math.min(1.6, dy * 0.045));
      state.velSkew += (desired - state.velSkew) * 0.16;
      const cleanSkew = Math.abs(state.velSkew) < 0.02 ? 0 : state.velSkew;
      for (const el of targets) {
        if (!el.matches(':hover')) {
          el.style.transform = cleanSkew === 0 ? '' : `skewY(${cleanSkew.toFixed(2)}deg)`;
        }
      }
      globalThis.requestAnimationFrame(tick);
    };
    globalThis.requestAnimationFrame(tick);
  }

  function bindPortalTransitions() {
    document.addEventListener('click', (ev) => {
      if (reduced) return;
      const btn = ev.target?.closest?.('.nw-theme-btn');
      if (!btn) return;
      const wipe = document.createElement('span');
      wipe.id = 'nwPortalWipe';
      wipe.style.left = `${ev.clientX}px`;
      wipe.style.top = `${ev.clientY}px`;
      document.body.append(wipe);
      setTimeout(() => { wipe.remove(); }, 700);
    }, { passive: true });
  }

  function mountHyperPillAndOverlay() {
    if (!document.getElementById('nwXrayOverlay')) {
      const overlay = document.createElement('div');
      overlay.id = 'nwXrayOverlay';
      overlay.setAttribute('aria-hidden', 'true');
      document.body.append(overlay);
    }
    if (document.getElementById('nwHyperPill')) return;

    const pill = document.createElement('div');
    pill.id = 'nwHyperPill';
    pill.setAttribute('role', 'region');
    pill.setAttribute('aria-label', 'Hyperreal Design Controls');

    const xrayBtn = document.createElement('button');
    xrayBtn.type = 'button';
    xrayBtn.id = 'nwXrayToggleBtn';
    xrayBtn.className = 'nw-hyper-btn';
    xrayBtn.setAttribute('aria-pressed', 'false');
    xrayBtn.title = 'Toggle X-Ray CAD Blueprint Mode (Alt+X)';
    xrayBtn.textContent = 'X-RAY';
    xrayBtn.addEventListener('click', () => { toggleXrayMode(xrayBtn); });

    const forgeBtn = document.createElement('button');
    forgeBtn.type = 'button';
    forgeBtn.id = 'nwForgeSealBtn';
    forgeBtn.className = 'nw-hyper-btn';
    forgeBtn.textContent = 'FORGE';
    forgeBtn.addEventListener('click', triggerSealForge);

    pill.append(xrayBtn, forgeBtn);
    document.body.append(pill);

    document.getElementById('nwPourCoffeeBtn')?.addEventListener('click', triggerSealForge);
    globalThis.addEventListener('scroll', scheduleXrayRender, { passive: true });
    globalThis.addEventListener('resize', scheduleXrayRender, { passive: true });
    globalThis.addEventListener('keydown', (ev) => {
      if (ev.altKey && ev.key.toLowerCase() === 'x') {
        ev.preventDefault();
        toggleXrayMode(xrayBtn);
      }
    });
  }

  initWebGLNebula();
  mountSplitFlapBoard();
  mountHyperPillAndOverlay();
  initScrollVelocityPhysics();
  bindPortalTransitions();
})();