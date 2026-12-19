/* The street labels and the font that arrives late.

   The backdrop - every shop sign and wall label - is baked once at start-up. If Cairo is not
   available at that moment the labels are baked in the fallback font and keep it for the session.
   The start-up race waits 1500ms so a broken font cannot hang the game, which means the bake can
   happen before the font lands. When it lands late, the backdrop is baked again.

   A repaint is only safe if it is deterministic: same inputs, same pixels, and no rng consumed on
   the way. That is what this measures.

   Run: node check-font.js               (exit 0 = repaint is deterministic and hooked up)
        node check-font.js --nohook     (positive control: the start-up hook is treated as missing,
                                         and the hook checks must then fail) */
const fs = require('fs');
const path = require('path');
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

const NOHOOK = process.argv.includes('--nohook');
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

// a canvas stub that records the drawing calls in order, with their arguments
function recorder() {
  const ops = [];
  const rec = name => (...a) => ops.push(name + ':' + a.map(v => (typeof v === 'number' ? v.toFixed(2) : String(v))).join(','));
  const stub = new Proxy({
    fillText: rec('text'), strokeText: rec('stext'), fillRect: rec('rect'), fill: rec('fill'),
    stroke: rec('stroke'), beginPath: rec('begin'), moveTo: rec('move'), lineTo: rec('line'),
    quadraticCurveTo: rec('quad'), arc: rec('arc'), ellipse: rec('ell'), closePath: rec('close'),
    save: rec('save'), restore: rec('restore'), translate: rec('tr'), rotate: rec('rot'),
    scale: rec('sc'), setTransform: rec('set'), clearRect: rec('clear'), drawImage: rec('img'),
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} })
  }, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  return { stub, ops };
}

const main = recorder();
function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => main.stub }; }
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => main.stub }), documentElement: {}, body: {} };
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {} };
globalThis.window.FM = FM;
require('../src/render.js');
const R = new FM.Renderer(fakeCanvas());

// the constructor baked it once
const firstBake = main.ops.length;
console.log('ops in the first bake: ' + firstBake);
ok(firstBake > 50, 'the backdrop bake must actually draw something, got ' + firstBake + ' ops');

// bake again, on a fresh recorder, and compare call for call
main.ops.length = 0;
R.repaintBackdrop();
const a = main.ops.slice();
main.ops.length = 0;
R.repaintBackdrop();
const b = main.ops.slice();
console.log('repaint ops: ' + a.length + ' / ' + b.length);
ok(a.length === b.length, 'two bakes of the same backdrop must make the same number of calls');
ok(a.join('|') === b.join('|'), 'two bakes of the same backdrop must be identical call for call');

// and the engine's own stream is untouched by a repaint
const e1 = new FM.Engine({ seed: 1234, bot: false });
const before = [e1.rng(), e1.rng(), e1.rng()];
const e2 = new FM.Engine({ seed: 1234, bot: false });
R.repaintBackdrop();
const after = [e2.rng(), e2.rng(), e2.rng()];
ok(before.join(',') === after.join(','), 'a repaint must not move the simulation stream');

// the start-up hook must exist: the font promise calls the repaint when it lands late
const bootSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'boot.js'), 'utf8');
const hooked = !NOHOOK && /fontReady\.then\([\s\S]{0,220}repaintBackdrop/.test(bootSrc);
console.log('start-up hook present: ' + hooked);
ok(hooked, 'the late font arrival must repaint the baked backdrop');
ok(typeof R.repaintBackdrop === 'function', 'the renderer must expose the repaint');

if (NOHOOK) {
  if (fails.length === 0) { console.log('FONT CONTROL DID NOT FAIL: the check is blind'); process.exit(1); }
  console.log('FONT CONTROL OK (' + fails.length + ' checks fail without the hook, as they must)');
  for (const f of fails) console.log('  - ' + f);
  process.exit(0);
}
if (fails.length) {
  console.log('FONT FAIL');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log('FONT OK');
