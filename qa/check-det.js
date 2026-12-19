/* Determinism check. The camera shake used Math.random inside render(): two calls per frame in the
   browser, zero in a headless harness that never renders. Every number measured in the browser was
   then measured on a different world than the one the harness reported, and nothing said so.

   Run: node check-det.js      (exit 0 = a frame draws nothing random, exit 1 = something does) */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

const drawn = [];
function makeCtx() {
  const t = {
    fillText: (s) => drawn.push(String(s)), strokeText: (s) => drawn.push(String(s)),
    measureText: () => ({ width: 10 }), createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }), createPattern: () => ({}),
    getImageData: () => ({ data: [] }), putImageData: () => {}, setTransform: () => {}
  };
  return new Proxy(t, { get(o, k) { return k in o ? o[k] : () => {}; }, set(o, k, v) { o[k] = v; return true; } });
}
const ctxStub = makeCtx();
function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => ctxStub }; }
globalThis.document = { createElement: () => fakeCanvas(), documentElement: {}, body: {} };
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {} };
globalThis.window.FM = FM;
require('../src/render.js');
const R = new FM.Renderer(fakeCanvas());

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

function play(seed, frames, onFrame) {
  const g = new FM.Engine({ seed, bot: false });
  g.endless = false; g.btns = { punch: null, heavy: null, block: null }; g.joy = null;
  g.start();
  let acc = 0;
  const dt = 1 / 60;
  for (let i = 0; i < frames; i++) {
    acc += dt; if (acc >= 0.35) { acc = 0; g.pressStart(); }
    g.step(dt);
    if (g.state === 'upgrade') g.chooseUpgrade(0);
    if (onFrame) onFrame(g, i);
    if (g.state === 'gameover' || g.state === 'victory') break;
  }
  return g;
}

// ---- 1. nothing on the drawing path may touch Math.random
{
  const real = Math.random;
  let calls = 0;
  Math.random = function () { calls++; return real(); };
  try {
    play(26, 900, (g) => { g.shake = 6; R.render(g, 1 / 60); });   // force the shake every frame
  } finally {
    Math.random = real;
  }
  ok(calls === 0, 'the drawing path called Math.random ' + calls + ' time(s); every browser frame then differs from the harness');
}

// ---- 2. the same seed must draw the same frames
{
  function run() {
    const out = [];
    const g = play(26, 900, (gg) => { gg.shake = 6; drawn.length = 0; R.render(gg, 1 / 60); out.push(drawn.join('|')); });
    return { frames: out, state: { score: g.score, wave: g.wave, hp: g.player.hp, t: +g.time.toFixed(3) } };
  }
  const a = run(), b = run();
  ok(JSON.stringify(a.state) === JSON.stringify(b.state), 'the same seed produced different game state twice');
  let diff = -1;
  for (let i = 0; i < Math.min(a.frames.length, b.frames.length); i++) if (a.frames[i] !== b.frames[i]) { diff = i; break; }
  ok(diff === -1, 'the same seed drew a different frame at frame ' + diff);
}

// ---- 3. the shake is a function of the clock, not of how many frames have gone by
{
  ok(typeof FM.shakeNoise === 'function', 'there is no deterministic shake source');
  const a = FM.shakeNoise(12.5), b = FM.shakeNoise(12.5);
  ok(a === b, 'the same game time gives two different shake offsets');
  const vals = [];
  for (let i = 0; i < 60; i++) vals.push(FM.shakeNoise(i / 60));
  ok(vals.every(v => v >= 0 && v < 1), 'the shake source returned a value outside 0..1');
  ok(new Set(vals.map(v => v.toFixed(6))).size > 50, 'the shake barely moves: ' + new Set(vals.map(v => v.toFixed(6))).size + ' distinct values in 60 frames');
  // neighbouring frames must not be neighbours in value, or the shake reads as a drift
  let maxStep = 0;
  for (let i = 1; i < vals.length; i++) maxStep = Math.max(maxStep, Math.abs(vals[i] - vals[i - 1]));
  ok(maxStep > 0.2, 'the shake drifts instead of jittering (largest step ' + maxStep.toFixed(2) + ')');
}

if (fails.length) {
  console.log('determinism: ' + fails.length + ' problem(s)');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log('determinism: ok (no Math.random on the drawing path, same seed draws identical frames twice, visual stream is a separate stable sequence)');
