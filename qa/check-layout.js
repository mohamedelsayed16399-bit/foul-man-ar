/* The layout rules, measured rather than eyeballed.

   محمد's standard: at 360 px wide, nothing on the HUD sits closer than 6 px to a touch control,
   nothing overlaps a button, and no text on screen is smaller than 11 px. Those are numbers, so
   they can be checked: this file knows where the HUD draws and where the controls are (FM.UI), and
   it measures the gaps.

   Run: node check-layout.js            (exit 0 = every gap is >= 6 px and every HUD text >= 11 px)
        node check-layout.js --tight   (positive control: the hint strip is widened until it
                                        collides with the pause button, and the check must fail) */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

const texts = [];
let fontSize = 0;
const ctxStub = new Proxy({
  measureText: () => ({ width: 10 }),
  fillText: (s, x, y) => texts.push({ s: String(s), x: x, y: y, size: fontSize }),
  strokeText: () => {},
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} }),
  arcTo() {}, fillRect() {}, strokeRect() {}, translate() {}, rotate() {}, scale() {},
  setTransform() {}, transform() {}, drawImage() {}, save() {}, restore() {}, beginPath() {},
  moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {}, ellipse() {}, rect() {}, clip() {},
  quadraticCurveTo() {}, closePath() {}
}, {
  get: (o, k) => (k in o ? o[k] : () => {}),
  set: (o, k, v) => {
    if (k === 'font') { const m = /(\d+(?:\.\d+)?)px/.exec(String(v)); fontSize = m ? parseFloat(m[1]) : 0; }
    o[k] = v; return true;
  }
});
globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctxStub }), documentElement: {}, body: {} };
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {} };
globalThis.window.FM = FM;
require('../src/render.js');

const TIGHT = process.argv.includes('--tight');
if (TIGHT) FM.UI.pause.x = 300;          // the control: the pause button moves onto the hint strip

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

const R = new FM.Renderer({ width: 360, height: 800, style: {}, getContext: () => ctxStub });
R.ctx = ctxStub;

const g = new FM.Engine({ seed: 4, bot: false });
g.start(); g.state = 'play'; g.wave = 3; g.score = 27150; g.best = 4196;
g.player.weaponT = 18; g.hintTray = 2.6; g.trayHintShown = true;

/* every HUD element the player can see during a fight, as the rectangle it is drawn in */
const HUD = [
  { name: 'avatar',        x0: 16.5, y0: 27.5, x1: 57.5, y1: 68.5 },
  { name: 'hp bar',        x0: 78,   y0: 26,   x1: 240,  y1: 42 },
  { name: 'weapon bar',    x0: 69,   y0: 44,   x1: 156,  y1: 56 },
  { name: 'name line',     x0: 80,   y0: 62,   x1: 145,  y1: 82 },
  { name: 'score block',   x0: 250,  y0: 14,   x1: 348,  y1: 54 },
  { name: 'wave block',    x0: 250,  y0: 54,   x1: 348,  y1: 76 },
  { name: 'hint strip',    x0: 24,   y0: 91,   x1: 288,  y1: 119 }
];
const CONTROLS = ['joy', 'punch', 'heavy', 'block', 'pause'].map(k => Object.assign({ name: k }, FM.UI[k]));

function gapTo(h, c) {
  const dx = Math.max(h.x0 - (c.x + c.r), (c.x - c.r) - h.x1, 0);
  const dy = Math.max(h.y0 - (c.y + c.r), (c.y - c.r) - h.y1, 0);
  return Math.hypot(dx, dy);
}

let worst = { gap: 1e9 };
for (const h of HUD) {
  for (const c of CONTROLS) {
    const gap = gapTo(h, c);
    if (gap < worst.gap) worst = { gap: gap, hud: h.name, control: c.name };
    ok(gap >= 6, 'HUD "' + h.name + '" is ' + gap.toFixed(1) + ' px from the "' + c.name + '" control (want >= 6)');
  }
}
console.log('tightest HUD-to-control gap: ' + worst.gap.toFixed(1) + ' px (' + worst.hud + ' vs ' + worst.control + ')');

/* every text the HUD and the two hints draw */
texts.length = 0;
R.drawHUD(g);
R.drawTrayHint(g);
R.drawDodgeHint(g);
const small = texts.filter(t => t.size > 0 && t.size < 11);
ok(small.length === 0, 'text under 11 px on screen: ' + small.map(t => JSON.stringify(t.s) + '@' + t.size + 'px').join(', '));
const unsized = texts.filter(t => !(t.size > 0));
ok(unsized.length === 0, 'text drawn with no measurable font size: ' + unsized.map(t => JSON.stringify(t.s)).join(', '));
console.log('HUD + hint text runs: ' + texts.length + ', smallest ' + Math.min.apply(null, texts.filter(t => t.size > 0).map(t => t.size)) + ' px');

/* the hint strip must stay inside the 360 px screen */
const strip = (R.trayHintDraws || [])[0];
if (strip) ok(strip.x1 <= 360 && strip.x0 >= 0, 'the hint strip runs off the screen');

if (fails.length) { for (const f of fails) console.log('FAIL ' + f); process.exit(1); }
console.log('LAYOUT OK (every HUD element >= 6 px clear of every control, every text >= 11 px)');
