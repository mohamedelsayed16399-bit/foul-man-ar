/* =====================================================================
   Boot: DOM, input, loop.
   ===================================================================== */
(function () {
  // storage can be blocked (private mode): never let it stop the boot
  function readBest() {
    try { return Number(localStorage.getItem('foulman.best') || 0) || 0; } catch (e) { return 0; }
  }
  function readWave() {
    try { return Number(localStorage.getItem('foulman.wave') || 0) || 0; } catch (e) { return 0; }
  }
  function storeWave(v) {
    try { localStorage.setItem('foulman.wave', String(v)); } catch (e) { }
  }
  function muted() {
    try { return localStorage.getItem('foulman.muted') === '1'; } catch (e) { return false; }
  }
  function storeMuted(v) {
    try { localStorage.setItem('foulman.muted', v ? '1' : '0'); } catch (e) { }
  }
  function dodged() {
    try { return localStorage.getItem('foulman.dodged') === '1'; } catch (e) { return false; }
  }
  function rememberDodge() {
    try { localStorage.setItem('foulman.dodged', '1'); } catch (e) { }
  }
  function storeBest(v) {
    try { localStorage.setItem('foulman.best', String(v)); } catch (e) { }
  }

  'use strict';
  const BUILD = 'r142 · 00:01';
  const FM = window.FM;
  const canvas = document.getElementById('game');
  const R = new FM.Renderer(canvas);
  FM.__renderer = R;

  const params = new URLSearchParams(location.search);
  const demo = params.get('demo') === '1';
  const startWave = Math.max(1, Math.min(12, parseInt(params.get('wave') || '1', 10) || 1));
  const fast = Math.max(0, Math.min(120, Number(params.get('fast') || 0) || 0));

  const g = new FM.Engine({ seed: demo ? Number(params.get('seed') || 7) : (Date.now() % 100000), bot: demo, hintDodge: !dodged() });
  FM.__game = g;   // qa/check-pause-quit.js drives the live game, not a copy of it
  g.best = readBest();
  g.bestWave = readWave();
  FM.Sfx.on = !muted();      // the player's choice, remembered between runs
  g.joy = { x: FM.UI.joy.x, y: FM.UI.joy.y, active: false, kx: 0, ky: 0 };
  g.btns = { punch: false, heavy: false, block: false };
  g.upgradePress = -1;
  // the scripted input channel (see Engine.prototype.applyScript). a script sets numbers here and
  // the game reads them every frame, the same way it reads a held key.
  g.script = { steer: 0, throttle: 0, punch: 0, heavy: 0, block: 0, dodge: 0 };
  window.__fm = { g: g, R: R, input: g.script };

  // the record has to survive closing the tab, not only a finished run: persist the highest score
  // seen, and never rewrite the same number twice
  let savedWave = readWave();
  function persistWave(v) {
    if (!(v > savedWave)) return;
    savedWave = v;
    storeWave(v);
  }
  let savedBest = -1;
  function persistBest(v) {
    if (!(v > savedBest)) return;
    savedBest = v;
    storeBest(v);
  }
  function saveBest() {
    persistBest(g.best);
  }

  function startRun() {
    FM.Sfx.init();
    FM.Sfx.startMusic();      // the street keeps a beat under the fight, until the switch says no
    g.start();
    g.hintDodge = !dodged();
    g.best = Math.max(g.best, readBest());
    g.bestAtStart = g.best;   // so the game-over panel can tell a new record from the standing one
    g.recordBeat = false;
    if (startWave > 1) {
      g.wave = startWave - 1;
      g.enemies = [];
      g.waveQueue = [];
      g.wavePhase = 'clear';
      g.waveTimer = 1.2;
      g.banner = null; g.bannerT = 0; g.bannerQueue = [];   // never announce wave 1 while sitting on wave 5
    }
  }

  /* ---------------- pointer input ---------------- */
  const pointers = new Map();
  const UI = FM.UI;

  function hit(b, x, y, pad) {
    return Math.hypot(x - b.x, y - b.y) <= b.r + (pad || 8);
  }

  function onDown(e) {
    const p = R.toDesign(e.clientX, e.clientY);
    FM.Sfx.init();
    pointers.set(e.pointerId, { x: p.x, y: p.y, role: null });

    if (g.state === 'title') { startRun(); return; }
    if (g.state === 'gameover') {
      if (p.y > 430 && p.y < 540) { startRun(); }
      return;
    }
    if (g.state === 'victory') {
      if (p.y > 380 && p.y < 448) { g.endless = true; g.state = 'play'; g.nextWave(); }
      else if (p.y > 450 && p.y < 505) { if (FM.LEGACY_QUIT || g.tapRestart()) { g.endless = false; startRun(); } return; }
      return;
    }
    if (g.state === 'upgrade') {
      const cards = g.upgradeChoices;
      for (let i = 0; i < cards.length; i++) {
        const y = 232 + i * 104;
        if (p.y > y && p.y < y + 92) { g.upgradePress = i; pointers.get(e.pointerId).role = 'card'; pointers.get(e.pointerId).card = i; return; }
      }
      return;
    }
    if (g.state === 'paused') {
      if (hit(UI.pauseResume, p.x, p.y, 18)) { g.resume(); return; }
      // LEGACY_QUIT restores the single-press restart for qa/check-pause-quit.js's control
      if (FM.LEGACY_QUIT && hit({ x: 180, y: 465, r: 21 }, p.x, p.y, 14)) { startRun(); return; }
      if (hit(UI.mute, p.x, p.y, 10)) {
        FM.Sfx.on = !FM.Sfx.on; storeMuted(!FM.Sfx.on);
        if (FM.Sfx.on) FM.Sfx.startMusic(); else FM.Sfx.stopMusic();
        return;
      }
      return;
    }
    if (g.state !== 'play') return;

    if (hit(UI.pause, p.x, p.y, 6)) { g.pause(); return; }
    if (hit(UI.punch, p.x, p.y, 10)) { g.btns.punch = true; g.input.tapPunch = true; pointers.get(e.pointerId).role = 'punch'; return; }
    if (hit(UI.heavy, p.x, p.y, 10)) { g.btns.heavy = true; g.input.tapHeavy = true; pointers.get(e.pointerId).role = 'heavy'; return; }
    if (hit(UI.block, p.x, p.y, 10)) { g.btns.block = true; pointers.get(e.pointerId).role = 'block'; return; }
    if (p.x < 190 && p.y > 560) {
      g.joy.active = true; g.joy.x = p.x; g.joy.y = p.y; g.joy.kx = 0; g.joy.ky = 0;
      g.joy.t0 = performance.now(); g.joy.flicked = false;
      pointers.get(e.pointerId).role = 'joy';
    }
  }

  function onMove(e) {
    const rec = pointers.get(e.pointerId);
    if (!rec) return;
    const p = R.toDesign(e.clientX, e.clientY);
    if (rec.role === 'joy') {
      const dx = p.x - g.joy.x, dy = p.y - g.joy.y;
      const len = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, len / (UI.joy.r - 10));
      g.joy.kx = (dx / len) * k; g.joy.ky = (dy / len) * k;
      // one flick per touch: a fast long throw of the thumb is a dodge, a slow drag is a walk
      if (!g.joy.flicked) {
        const f = FM.flickDir(dx, dy, (performance.now() - g.joy.t0) / 1000, k);
        if (f && g.tryDodge && g.tryDodge(f.x, f.z)) g.joy.flicked = true;
      }
    } else if (rec.role === 'card') {
      const y = 232 + rec.card * 104;
      g.upgradePress = (p.y > y && p.y < y + 92) ? rec.card : -1;
    }
  }

  function onUp(e) {
    const rec = pointers.get(e.pointerId);
    if (!rec) return;
    pointers.delete(e.pointerId);
    const p = R.toDesign(e.clientX, e.clientY);
    if (rec.role === 'joy') { g.joy.active = false; g.joy.kx = 0; g.joy.ky = 0; g.joy.x = UI.joy.x; g.joy.y = UI.joy.y; }
    if (rec.role === 'punch') g.btns.punch = false;
    if (rec.role === 'heavy') g.btns.heavy = false;
    if (rec.role === 'block') g.btns.block = false;
    if (rec.role === 'card') {
      const y = 232 + rec.card * 104;
      if (p.y > y && p.y < y + 92) { g.upgradePress = -1; g.chooseUpgrade(rec.card); }
      else g.upgradePress = -1;
    }
  }

  canvas.addEventListener('pointerdown', function (e) { e.preventDefault(); onDown(e); }, { passive: false });
  canvas.addEventListener('pointermove', function (e) { e.preventDefault(); onMove(e); }, { passive: false });
  canvas.addEventListener('pointerup', function (e) { e.preventDefault(); onUp(e); }, { passive: false });
  canvas.addEventListener('pointercancel', function (e) { e.preventDefault(); onUp(e); }, { passive: false });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  /* ---------------- keyboard ---------------- */
  const keys = {};
  const lastDir = { t: 0, k: '' };
  // qa/check-pause-quit.js drives the real pointer handler rather than re-implementing its hit
  // tests: one tap at a design coordinate, exactly what a thumb at that pixel does.
  FM.__tap = function (x, y) {
    const sc = (isFinite(R.scale) && R.scale > 0) ? R.scale : 1;
    const ox = isFinite(R.ox) ? R.ox : 0, oy = isFinite(R.oy) ? R.oy : 0;
    const ev = { pointerId: 91, clientX: ox + x * sc, clientY: oy + y * sc, preventDefault() {} };
    onDown(ev); onUp(ev);
  };

  // qa/check-latch.js needs a press and a release as separate events, because the defect it looks
  // for lives exactly between them: an assign on down that nothing ever undoes.
  FM.__hold = function (x, y, id) {
    const sc = (isFinite(R.scale) && R.scale > 0) ? R.scale : 1;
    const ox = isFinite(R.ox) ? R.ox : 0, oy = isFinite(R.oy) ? R.oy : 0;
    onDown({ pointerId: id || 71, clientX: ox + x * sc, clientY: oy + y * sc, preventDefault() {} });
  };
  FM.__move = function (x, y, id) {
    const sc = (isFinite(R.scale) && R.scale > 0) ? R.scale : 1;
    const ox = isFinite(R.ox) ? R.ox : 0, oy = isFinite(R.oy) ? R.oy : 0;
    onMove({ pointerId: id || 71, clientX: ox + x * sc, clientY: oy + y * sc, preventDefault() {} });
  };
  FM.__release = function (x, y, id) {
    const sc = (isFinite(R.scale) && R.scale > 0) ? R.scale : 1;
    const ox = isFinite(R.ox) ? R.ox : 0, oy = isFinite(R.oy) ? R.oy : 0;
    onUp({ pointerId: id || 71, clientX: ox + x * sc, clientY: oy + y * sc, preventDefault() {} });
  };
  FM.__key = function (k, down) { keys[String(k).toLowerCase()] = !!down; };
  FM.__read = function () { readKeys(); return g.input; };

  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (!keys[k]) {                      // a fresh press, not a held-key repeat
      if (k === 'j' || k === 'z') g.input.tapPunch = true;
      if (k === 'k' || k === 'x') g.input.tapHeavy = true;
      // double-tapping a direction key dodges, the way double-tapping a stick does
      const dir = { arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0],
                    arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1] }[k];
      if (dir) {
        const now = performance.now();
        if (lastDir.k === k && now - lastDir.t < 260) {
          if (g.tryDodge && g.tryDodge(dir[0], dir[1])) lastDir.t = 0;
        }
        lastDir.k = k; lastDir.t = now;
      }
    }
    keys[e.key.toLowerCase()] = true;
    if (g.state === 'title' && (e.key === ' ' || e.key === 'Enter')) startRun();
    if (e.key === ' ') e.preventDefault();
  });
  window.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

  function readKeys() {
    if (demo) return;
    let x = 0, z = 0;
    if (keys['arrowleft'] || keys['a']) x -= 1;
    if (keys['arrowright'] || keys['d']) x += 1;
    if (keys['arrowup'] || keys['w']) z -= 1;
    if (keys['arrowdown'] || keys['s']) z += 1;
    if (x || z) { g.input.x = x; g.input.z = z; }
    else if (!g.joy.active) { g.input.x = 0; g.input.z = 0; }
    if (g.joy.active) { g.input.x = g.joy.kx; g.input.z = g.joy.ky; }
    g.input.punch = g.btns.punch || !!keys['j'] || !!keys['z'];
    g.input.heavy = g.btns.heavy || !!keys['k'] || !!keys['x'];
    g.input.block = g.btns.block || !!keys['l'] || !!keys['c'] || !!keys['shift'];
  }

  /* A held input whose release never arrives latches the control on: alt-tab while walking, a phone
     call over the game, the browser stealing the gesture, a finger lifted off the canvas. Nothing in
     this layer reads a stale value once these fire, so every one of them zeroes the whole input. */
  function clearInput() {
    if (FM.LEGACY_LATCH) return;         // the control: the old behaviour, where only a release cleared
    for (const k in keys) keys[k] = false;
    g.btns.punch = false; g.btns.heavy = false; g.btns.block = false;
    g.joy.active = false; g.joy.kx = 0; g.joy.ky = 0;
    g.input.x = 0; g.input.z = 0;
    g.input.punch = false; g.input.heavy = false; g.input.block = false;
    pointers.clear();
  }
  FM.__clearInput = clearInput;
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', function () { if (document.hidden) clearInput(); });

  /* ---------------- loop ---------------- */
  let last = performance.now(), acc = 0;
  const STEP = 1 / 60;

  // measured on raw wall time, before the simulation's clamp: a counter that cannot report a bad
  // number is worse than no counter, so nothing here is ever clamped
  const FPS = { frames: 0, since: last, fps: 0, renderMs: 0, stepMs: 0 };
  let lastWave = 0;
  const RATE = { frames: 0, since: last, fps: 0 };

  function frame(now) {
    const raw = (now - last) / 1000;
    last = now;
    const dt = Math.min(0.1, raw);

    FPS.frames++;
    const el = now - FPS.since;
    if (el >= 500) { FPS.fps = FPS.frames * 1000 / el; FPS.frames = 0; FPS.since = now; }

    const t0 = performance.now();
    acc += dt;
    let guard = 0;
    while (acc >= STEP && guard < 6) {
      readKeys();
      g.step(STEP);
      acc -= STEP;
      guard++;
    }
    if (acc > STEP * 6) acc = 0;
    if (g.state === 'gameover' || g.state === 'victory' || g.state === 'dying') saveBest();
    if (g.wave !== lastWave) { lastWave = g.wave; if (g.score > 0) persistBest(Math.max(g.best, g.score)); persistWave(g.bestWave); }
    if (g.dodgeDone) rememberDodge();     // the dodge hint is never shown again after the first one
    const t1 = performance.now();
    R.render(g, dt);
    const t2 = performance.now();
    FPS.stepMs = FPS.stepMs ? FPS.stepMs * 0.9 + (t1 - t0) * 0.1 : (t1 - t0);
    FPS.renderMs = FPS.renderMs ? FPS.renderMs * 0.9 + (t2 - t1) * 0.1 : (t2 - t1);
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', () => R.resize());
  window.addEventListener('orientationchange', () => setTimeout(() => R.resize(), 120));
  // Leaving the game is not a decision to keep fighting. A call, a notification, a locked phone:
  // the tab hides, or the window loses focus while staying visible, and without this the fight kept
  // running - the player came back to a body. It stops on an explicit pause screen instead, so the
  // way back is a tap, not a surprise.
  const leaveGame = () => { last = performance.now(); acc = 0; g.pause(); };
  document.addEventListener('visibilitychange', () => { last = performance.now(); acc = 0; if (document.hidden) g.pause(); });
  window.addEventListener('blur', leaveGame);
  window.addEventListener('pagehide', () => { if (g.score > 0) persistBest(Math.max(g.best, g.score)); persistWave(g.bestWave); });

  /* ---------------- build fingerprint ---------------- */
  // the stamp the eye reads is the badge; the stamp a tool reads is this one, so a harness never has
  // to scrape page text and guess which number is the build
  window.BUILD = BUILD;
  console.info('[فول مان] build ' + BUILD + ' · ' + location.href);
  window.__TEST = {
    build: BUILD,
    state: function () {
      return {
        build: BUILD,
        state: g.state, wave: g.wave, score: g.score,
        hp: g.player.hp, maxHp: g.player.maxHp,
        enemies: g.enemies.filter(function (e) { return !e.dead; }).length,
        remaining: g.remaining ? g.remaining() : null,
        fps: Math.round(FPS.fps * 10) / 10,
        renderMs: Math.round(FPS.renderMs * 10) / 10,
        stepMs: Math.round(FPS.stepMs * 10) / 10,
        dpr: R.dpr, cssW: R.cssW, cssH: R.cssH
      };
    }
  };
  (function footer() {
    const d = document.createElement('div');
    d.textContent = BUILD;
    // bottom-left, not centred: the canvas draws its own footer line across the middle of the
    // last row, and a centred stamp collided with it as soon as the canvas was scaled down
    d.style.cssText = 'position:fixed;bottom:6px;left:6px;' +
      'font:700 13px/1 Cairo,system-ui,sans-serif;color:rgba(255,226,190,0.78);' +
      'letter-spacing:0.04em;pointer-events:none;z-index:5;direction:ltr';
    document.body.appendChild(d);
  })();

  function begin() {
    if (demo) startRun();
    if (fast > 0) { for (let i = 0; i < fast * 60; i++) { readKeys(); g.step(STEP); } }
    const scr = params.get('screen');
    if (scr) g.bot = false;
    if (scr === 'upgrade') { g.offerUpgrades(); }
    if (scr === 'gameover') { g.state = 'gameover'; }
    if (scr === 'victory') { g.state = 'victory'; }
    requestAnimationFrame(frame);
  }
  if (document.fonts && document.fonts.load) {
    const fontReady = Promise.all([document.fonts.load('900 40px Cairo'), document.fonts.load('700 20px Cairo')]);
    let started = false;
    const start = () => { if (!started) { started = true; begin(); } };
    Promise.race([fontReady, new Promise(res => setTimeout(res, 1500))]).then(start).catch(start);
    // the timeout above keeps a broken font from hanging the game, but it also lets the first bake
    // happen with the fallback. when Cairo does arrive, bake again: the labels are drawn once, and
    // they would otherwise keep the fallback for the whole session
    fontReady.then(() => { if (started && R && R.repaintBackdrop) R.repaintBackdrop(); }).catch(() => {});
  } else begin();
})();
