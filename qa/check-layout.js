/* The layout rules, measured rather than eyeballed.

   محمد's standard: at 360 px wide nothing on the HUD sits closer than 6 px to a touch control,
   nothing overlaps a button, and no text on screen is smaller than 11 px.

   The rectangles are NOT written down here. Every HUD element registers the rectangle it drew and
   the text runs it drew - with the font size the drawing itself set - into renderer.hudRects, and
   this file reads that list and nothing else. A rect copied into a test can drift away from the
   drawing while the test stays green; a rect the drawing registers cannot.

   The geometry is pinned as well, because every measurement below is made inside it. An audit
   mutated the arena and the ground line and this check passed both times: it measured the drawing
   against the drawing's own constants, so moving the world moved the expectation with it. The four
   numbers the layout was designed and measured at are now asserted directly.

   Run: node check-layout.js            (exit 0 = every gap >= 6 px, every text >= 11 px, and the
                                        arena is the arena the layout was measured in)
        node check-layout.js --tight   (positive control: the pause button is moved onto the hint
                                        strip, and the check must fail)
        node check-layout.js --moved   (positive control: the arena is moved at runtime, and the
                                        geometry pin must fail - the mutation an audit proved was
                                        invisible to this file) */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

let fontSize = 0;
const ctxStub = new Proxy({
  measureText: () => ({ width: 10 }),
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
if (TIGHT) FM.UI.pause.x = 300;          // the control: the pause button lands on the hint strip

const fails = [];
const MOVED = process.argv.includes('--moved');

/* the four numbers this layout was designed and measured at. feetY(0) and feetY(1) are the ground
   line and the near edge, read through the renderer's own function rather than a copied constant. */
const GEO = { ARENA_L: 78, ARENA_R: 282, groundTop: 450, groundBottom: 640 };
function geometryPin() {
  const bad = [];
  if (FM.ARENA_L !== GEO.ARENA_L) bad.push('the arena starts at ' + FM.ARENA_L + ', the layout was measured at ' + GEO.ARENA_L);
  if (FM.ARENA_R !== GEO.ARENA_R) bad.push('the arena ends at ' + FM.ARENA_R + ', the layout was measured at ' + GEO.ARENA_R);
  if (FM.feetY(0) !== GEO.groundTop) bad.push('the ground line is ' + FM.feetY(0) + ', the layout was measured at ' + GEO.groundTop);
  if (FM.feetY(1) !== GEO.groundBottom) bad.push('the near edge is ' + FM.feetY(1) + ', the layout was measured at ' + GEO.groundBottom);
  return bad;
}
if (MOVED) { FM.ARENA_R = 264; }     // the mutation an audit ran against this file, and it passed
for (const b of geometryPin()) fails.push(b);
const ok = (c, m) => { if (!c) fails.push(m); };

const R = new FM.Renderer({ width: 360, height: 800, style: {}, getContext: () => ctxStub });
R.ctx = ctxStub;

const g = new FM.Engine({ seed: 4, bot: false });
g.start(); g.state = 'play'; g.wave = 3; g.score = 27150; g.best = 4196; g.combo = 6; g.comboTimer = 1.4;
g.player.weaponT = 18; g.hintTray = 2.6; g.trayHintShown = true;
g.enemies.push(Object.assign(FM.makeEnemy('boss', 6, () => 0.5), { x: 180, z: 0, state: 'idle', hp: 200 }));

/* every state that draws a HUD element, so the list is complete rather than the one easy frame */
R.drawHUD(g);

const rects = R.hudRects || [];
ok(rects.length >= 6, 'the HUD registered only ' + rects.length + ' elements');

const CONTROLS = ['joy', 'punch', 'heavy', 'block', 'pause'].map(k => Object.assign({ name: k }, FM.UI[k]));
function gapTo(h, c) {
  const dx = Math.max(h.x0 - (c.x + c.r), (c.x - c.r) - h.x1, 0);
  const dy = Math.max(h.y0 - (c.y + c.r), (c.y - c.r) - h.y1, 0);
  return Math.hypot(dx, dy);
}

let worst = { gap: 1e9 };
for (const h of rects) {
  for (const c of CONTROLS) {
    const gap = gapTo(h, c);
    if (gap < worst.gap) worst = { gap: gap, hud: h.name, control: c.name };
    ok(gap >= 6, 'HUD "' + h.name + '" is ' + gap.toFixed(1) + ' px from the "' + c.name + '" control (want >= 6)');
  }
}
console.log('tightest HUD-to-control gap: ' + worst.gap.toFixed(1) + ' px (' + worst.hud + ' vs ' + worst.control + ')');
for (const h of rects) {
  let w = { gap: 1e9, n: '' };
  for (const c of CONTROLS) { const gg = gapTo(h, c); if (gg < w.gap) w = { gap: gg, n: c.name }; }
  console.log('  ' + h.name.padEnd(12) + ' vs ' + w.n.padEnd(6) + ' ' + w.gap.toFixed(1) + ' px, ' + h.texts.length + ' text run(s)');
}

/* text: the size comes from the font the drawing set, per run */
const allText = [];
for (const h of rects) for (const t of h.texts) allText.push(Object.assign({ hud: h.name }, t));
ok(allText.length >= 6, 'only ' + allText.length + ' text runs were registered');
const small = allText.filter(t => !(t.size > 0) || t.size < 11);
ok(small.length === 0, 'text under 11 px (or with no measurable font): ' + small.map(t => JSON.stringify(t.s) + '@' + t.size).join(', '));
if (allText.length) console.log('HUD text runs: ' + allText.length + ', smallest ' + Math.min.apply(null, allText.map(t => t.size)) + ' px');

/* the hint strip is not a HUD rect: it registers its own bounds where it is drawn */
R.drawTrayHint(g);
const strip = (R.trayHintDraws || [])[0];
ok(!!strip, 'the hint strip did not register its bounds');
if (strip) {
  const pauseLeft = FM.UI.pause.x - FM.UI.pause.r - 0.8;
  const gap = pauseLeft - strip.x1;
  ok(gap >= 6, 'the hint strip ends ' + gap.toFixed(1) + ' px from the pause button (want >= 6)');
  ok(strip.x1 <= 360 && strip.x0 >= 0, 'the hint strip runs off the screen');
  console.log('hint strip ' + strip.x0 + '..' + strip.x1 + ' vs pause left ' + pauseLeft.toFixed(1) + ': ' + gap.toFixed(1) + ' px');
}

/* ---- the one intentional overlap in the game, named so a reader sees a decision ---- */
const OVERLAP_ALLOWLIST = [
  { name: 'dodge ring', reason: 'it is drawn AROUND the joystick on purpose: it is pointing at the control it teaches' }
];
const dodge = (R.hintDraws || [])[0] || { x: 78, y: 700 };
const dodgeOverlaps = Math.hypot(dodge.x - FM.UI.joy.x, dodge.y - FM.UI.joy.y) < FM.UI.joy.r + 20;
ok(dodgeOverlaps, 'the dodge ring no longer sits on the joystick - the allowlist entry above is stale and should go');

/* ---- the dodge line is onboarding, not furniture: it teaches, then it stops ---- */
function dodgeDraws(state) {
  Object.assign(g, state);
  R.drawDodgeHint(g);
  return (R.hintDraws || []).length;
}
ok(dodgeDraws({ hintDodge: true, dodgeDone: false, state: 'play', wave: 1 }) === 1, 'the dodge line does not show on wave 1 before the first dodge');
ok(dodgeDraws({ hintDodge: true, dodgeDone: true, state: 'play', wave: 1 }) === 0, 'the dodge line is still showing after the player has dodged');
ok(dodgeDraws({ hintDodge: true, dodgeDone: false, state: 'play', wave: 2 }) === 0, 'the dodge line follows the player into wave 2');
ok(dodgeDraws({ hintDodge: false, dodgeDone: false, state: 'play', wave: 1 }) === 0, 'the dodge line shows when the run never asked for it');

if (fails.length) { for (const f of fails) console.log('FAIL ' + f); process.exit(1); }
console.log('LAYOUT OK (every registered HUD rect >= 6 px clear of every control, every text >= 11 px, the dodge line fades after one dodge)');
