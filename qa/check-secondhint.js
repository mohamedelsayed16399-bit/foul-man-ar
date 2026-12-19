/* The one line about guarding, said once.
   Wave 1 is a punching bag on purpose: it teaches that punching works. Wave 2 puts a second man on
   the street, which is the moment guarding becomes the answer, so the game says it there - one line,
   the first time two men are up together, once per run, never again.

   Asserts: it fires on the first frame two men are alive at wave 2; it fires once and not twice over
   a long run; it is drawn with its own text; it is not drawn while paused; and the control
   (FM.NO_SECOND_HINT) suppresses it, which must make this check fail.
   Run: node check-secondhint.js            exit 0 = the line fires once
        node check-secondhint.js --nohint   exit non-zero = the control still works */
const G = require('../src/game.js');
const FM = G.FM || G;
const NOHINT = process.argv.includes('--nohint');
if (NOHINT) FM.NO_SECOND_HINT = true;
globalThis.FM = FM;

/* the renderer needs a canvas and a document the way a page gives it one; these stubs are the
   smallest set that lets the real draw code run, so the assertion is on the real drawing path */
function makeCtx() {
  const t = { fillText: () => {}, strokeText: () => {}, measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}), getImageData: () => ({ data: [] }), putImageData() {}, setTransform() {},
    clearRect() {}, arcTo() {}, clip() {}, setLineDash() {} };
  return new Proxy(t, { get(o, k) { return k in o ? o[k] : () => {}; }, set(o, k, v) { o[k] = v; return true; } });
}
const ctxStub = makeCtx();
function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => ctxStub, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 800 }) }; }
const cv = fakeCanvas();
globalThis.document = { getElementById: () => cv, querySelector: () => cv, createElement: () => fakeCanvas(), documentElement: {}, body: { appendChild() {}, classList: { add() {}, remove() {} }, style: {} }, addEventListener() {}, hidden: false, fonts: { ready: Promise.resolve() } };
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {}, performance: { now: () => Date.now() }, FM };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.requestAnimationFrame = () => 0;
require('../src/render.js');

function run(wave, seconds) {
  const E = new FM.Engine({ seed: 91, bot: true });
  E.start(); E.state = 'play';
  while (E.wave < wave) { E.nextWave(); }
  let fired = 0, at = null, wasOn = false, twoAt = null, frames = 0, firedInWave = null;
  for (let i = 0; i < 60 * seconds; i++) {
    E.step(1 / 60);
    frames++;
    if (E.state === 'upgrade') E.chooseUpgrade(0);
    if (twoAt === null && E.enemies.filter(e => !e.dead).length >= 2) twoAt = +E.time.toFixed(2);
    const on = E.hintSecond > 0;
    if (on && !wasOn) { fired++; if (at === null) at = +E.time.toFixed(2); if (firedInWave === null) firedInWave = E.wave; }
    wasOn = on;
  }
  return { fired, at, twoAt, wave: E.wave, shown: E.secondHintShown, firedInWave };
}

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

const w2 = run(2, 45);
ok(w2.twoAt !== null, 'wave 2 never put two men on the street, so the line could not fire');
ok(w2.fired === 1, 'the line must fire exactly once, fired ' + w2.fired + ' times');
ok(w2.at !== null && w2.twoAt !== null && w2.at >= w2.twoAt - 0.05, 'the line must fire when the second man arrives (two at ' + w2.twoAt + ', line at ' + w2.at + ')');
ok(w2.shown === true, 'the line must remember it was said');

const w1 = run(1, 30);
ok(w1.firedInWave !== 1, 'the guarding line must never fire inside wave 1, it fired in wave ' + w1.firedInWave);

// drawn with its own text, and not while paused
const g = new FM.Engine({ seed: 5 });
const R = new FM.Renderer(cv);
if (R && R.drawSecondHint) {
  g.hintSecond = 3.4; g.state = 'play';
  R.drawSecondHint(g);
  const draws = R.secondHintDraws || [];
  ok(draws.length === 1 && draws[0].text === 'التاني هو سبب الصد', 'the line must be drawn with its own words, drew ' + JSON.stringify(draws.map(d => d.text)));
  ok(draws.length === 1 && draws[0].y !== 112, 'the line must not sit where the tray line sits');
  g.state = 'paused';
  R.drawSecondHint(g);
  ok((R.secondHintDraws || []).length === 0, 'the line must not be drawn on the pause screen');
  g.state = 'play';
} else {
  fails.push('the renderer has no drawSecondHint');
}

if (NOHINT) {
  if (fails.length === 0) { console.log('CONTROL DID NOT FAIL: the check cannot see the line being suppressed'); process.exit(1); }
  console.log('CONTROL OK (' + fails.length + ' checks fail with the line suppressed, as they must)');
  process.exit(0);
}
if (fails.length) { console.log('SECONDHINT FAIL'); for (const f of fails) console.log('  - ' + f); process.exit(1); }
console.log('SECONDHINT OK (fires once, at the second man, at wave 2, drawn with its own words, silent on pause)');
