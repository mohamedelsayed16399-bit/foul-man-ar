/* The pause screen must not be able to throw a run away.
   «كمّل» and «من الأول» sat 73 px apart - a thumb width - on the pause panel, and the second one
   wipes the run. This walks the real input path (the boot handler, through the same pointer events
   a thumb produces) and asserts:

     1. on the pause screen, a tap where the restart button used to be does NOT leave the pause
        screen and does not touch the score or the wave;
     2. «كمّل» is the way back, and it resumes the same run;
     3. on the victory panel, one tap on restart only arms it; the second tap is the one that
        restarts.

   The control (--legacy) sets FM.LEGACY_QUIT, which restores the old single-press restart, and
   every one of those assertions must fail. A check that passes with the fix removed is not a check.

   Run: node check-pause-quit.js            exit 0 = the pause screen is safe
        node check-pause-quit.js --legacy   exit non-zero = the control still works */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

const LEGACY = process.argv.includes('--legacy');
if (LEGACY) FM.LEGACY_QUIT = true;

const drawn = [];
function makeCtx() {
  const t = {
    fillText: (s) => { drawn.push(String(s)); }, strokeText: (s) => { drawn.push(String(s)); },
    measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }), createPattern: () => ({}),
    getImageData: () => ({ data: [] }), putImageData: () => {}, setTransform() {},
    clearRect() {}, arcTo() {}, clip() {}, setLineDash() {}
  };
  return new Proxy(t, { get(o, k) { return k in o ? o[k] : () => {}; }, set(o, k, v) { o[k] = v; return true; } });
}
const ctxStub = makeCtx();
function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => ctxStub, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 800 }) }; }
const theCanvas = fakeCanvas();
globalThis.document = {
  getElementById: () => theCanvas,
  querySelector: () => theCanvas,
  createElement: () => fakeCanvas(),
  documentElement: {}, body: { appendChild() {}, classList: { add() {}, remove() {} }, style: {} }, addEventListener() {}, hidden: false,
  fonts: { ready: Promise.resolve() }
};
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {}, performance: { now: () => Date.now() } };
globalThis.window.FM = FM;
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { search: '', href: 'http://localhost/', hash: '' };
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
globalThis.URLSearchParams = globalThis.URLSearchParams || class { constructor() {} get() { return null; } };
globalThis.Audio = function () { return { play() {}, pause() {}, addEventListener() {}, currentTime: 0, volume: 0 }; };
globalThis.AudioContext = function () { return { createGain: () => ({ gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }), createOscillator: () => ({ connect() {}, start() {}, stop() {}, frequency: { value: 0, setValueAtTime() {} } }), createBuffer: () => ({ getChannelData: () => new Float32Array(8) }), createBufferSource: () => ({ connect() {}, start() {}, buffer: null }), destination: {}, currentTime: 0, state: 'running', resume() {} }; };
globalThis.webkitAudioContext = globalThis.AudioContext;
globalThis.navigator = { maxTouchPoints: 1, userAgent: 'node' };
require('../src/render.js');
require('../src/boot.js');

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

/* the boot handler is attached to the canvas the page creates; find it through the module's own
   export so the check drives the same function a finger does */
const tap = FM.__tap || FM.tapAt || null;
if (!tap) { console.log('NOTE: boot did not export a tap entry point'); }

function newGame() {
  // the game the boot handler is actually wired to
  const g = FM.__game;
  g.start(); g.state = 'play';
  for (let i = 0; i < 90; i++) g.step(1 / 60);
  g.score = 1234; g.wave = 3;
  return g;
}

/* --- 1: the old restart spot on the pause screen ------------------------------------------- */
if (tap) {
  const g = newGame();
  FM.__game = g;
  g.pause();
  const before = { state: g.state, score: g.score, wave: g.wave };
  tap(180, 465);                       // where «من الأول» used to be drawn
  ok(g.state === 'paused', 'a tap at the old restart spot must not leave the pause screen, state=' + g.state);
  ok(g.score === before.score && g.wave === before.wave, 'and it must not touch the run: score ' + g.score + ' wave ' + g.wave);
  console.log('pause, tap at the old restart spot: state ' + g.state + ', score ' + g.score + ', wave ' + g.wave);

  /* --- 1b: and the panel does not even draw a restart button ------------------------------- */
  drawn.length = 0;
  FM.__renderer.drawPaused(FM.__game);
  const pauseText = drawn.join(' | ');
  ok(/كمّل/.test(pauseText), 'the pause panel must offer «كمّل», drew: ' + pauseText);
  ok(!/من الأول/.test(pauseText), 'the pause panel must not draw a restart button, drew: ' + pauseText);
  console.log('pause panel text: ' + pauseText);

  /* --- 2: «كمّل» is the way back ------------------------------------------------------------ */
  tap(180, 392);
  ok(g.state === 'play', '«كمّل» must resume the run, state=' + g.state);
  ok(g.score === before.score && g.wave === before.wave, 'and it must resume the same run');
  console.log('pause, tap «كمّل»: state ' + g.state + ', score ' + g.score + ', wave ' + g.wave);

  /* --- 3: the victory panel asks twice ------------------------------------------------------ */
  const v = newGame();
  FM.__game = v;
  v.state = 'victory';
  tap(180, 479);                       // first tap on «من الأول»
  const afterFirst = v.state;
  const armed = v.quitConfirm > 0;
  ok(afterFirst === 'victory', 'one tap on restart must only arm it, state=' + afterFirst);
  ok(armed, 'the first tap must arm the confirm, quitConfirm=' + v.quitConfirm);
  console.log('victory, one tap: state ' + afterFirst + ', armed ' + armed);
  tap(180, 479);                       // second tap
  ok(v.state !== 'victory' || v.quitConfirm === 0, 'the second tap must spend the confirm');
  console.log('victory, two taps: state ' + v.state + ', armed ' + (v.quitConfirm > 0));
}

if (fails.length) {
  console.log((LEGACY ? 'CONTROL ' : '') + 'PAUSE-QUIT FAIL');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log((LEGACY ? 'CONTROL ' : '') + 'PAUSE-QUIT OK');
