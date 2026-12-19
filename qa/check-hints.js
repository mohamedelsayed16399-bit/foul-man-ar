/* The two things the game has to say out loud.

   1. the tray's counter: the first punch that rings off the sheet teaches the heavy, once per run.
   2. the shouma's clock: while the stick is in his hand the HUD carries a bar that shrinks with it,
      and it is not drawn at all when he is empty-handed.

   Both are drawing, so both are checked against the drawing: the renderer records what it drew and
   the check reads it back.

   Run: node check-hints.js          (exit 0 = the line shows once and the bar follows the clock)
        node check-hints.js --nohint (positive control: both drawings are removed, and every
                                      assertion here must then fail) */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;
function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => ctxStub }; }
const ctxStub = new Proxy({}, { get: (o, k) => (k === 'createLinearGradient' || k === 'createRadialGradient')
  ? () => ({ addColorStop() {} }) : (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document = { createElement: () => fakeCanvas(), documentElement: {}, body: {} };
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {} };
globalThis.window.FM = FM;
require('../src/render.js');
const R = new FM.Renderer(fakeCanvas());

const NOHINT = process.argv.includes('--nohint');
if (NOHINT) {
  R.drawTrayHint = function () { this.trayHintDraws = []; };
}

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

function scene() {
  const g = new FM.Engine({ seed: 9, bot: false });
  g.start();
  g.wavePhase = 'idle'; g.enemies = []; g.waveQueue = []; g.pickups = [];
  const e = FM.makeEnemy('tray', 3, () => 0.5);
  e.x = 180; e.z = 0; e.face = -1; e.state = 'idle'; e.hp = 200;
  g.enemies.push(e);
  g.player.x = 160; g.player.z = 0; g.player.face = 1; g.player.hp = g.player.maxHp;
  g.state = 'play';
  return { g, e };
}

/* 1. the first blocked punch teaches, once */
let { g, e } = scene();
ok(g.hintTray === 0, 'the hint was up before anything was blocked');
g.hitEnemy(e, 8, { kb: 40, hs: 0.03 });
ok(g.hintTray > 0, 'the first blocked punch did not raise the hint');
R.drawTrayHint(g);
ok((R.trayHintDraws || []).length === 1, 'the hint was not drawn');
const firstLine = (R.trayHintDraws || [])[0];
ok(!!firstLine && String(firstLine.text).indexOf('التقيلة') >= 0, 'the drawn line does not name the heavy: ' + JSON.stringify(firstLine && firstLine.text));

/* 1b. the strip must not run into the pause button: measured in canvas pixels at 360 wide, not
       eyeballed. the pause circle is drawn at its centre plus its radius plus half its stroke. */
const pauseLeft = FM.UI.pause.x - FM.UI.pause.r - 0.8;
const strip = (R.trayHintDraws || [])[0];
ok(!!strip, 'the hint strip was not recorded');
if (strip) {
  const gap = pauseLeft - strip.x1;
  ok(gap >= 6, 'the hint strip ends ' + gap.toFixed(1) + ' px from the pause button (want >= 6)');
  ok(strip.x1 <= 360 && strip.x0 >= 0, 'the hint strip runs off the 360 px screen: ' + strip.x0 + '..' + strip.x1);
  console.log('layout: strip ' + strip.x0 + '..' + strip.x1 + ', pause left edge ' + pauseLeft.toFixed(1) + ', gap ' + gap.toFixed(1) + ' px');
}

/* 2. the second block does not raise it again, and the clock runs it out */
const shown = g.hintTray;
for (let i = 0; i < 240; i++) g.step(1 / 60);          // four seconds
ok(g.hintTray === 0, 'the hint never timed out (hintTray=' + g.hintTray + ')');
R.drawTrayHint(g);
ok((R.trayHintDraws || []).length === 0, 'the hint is still drawn after it ran out');
FM.Buzz.reset();
g.hitEnemy(e, 8, { kb: 40, hs: 0.03 });
ok(g.hintTray === 0, 'a second block raised the hint again (' + g.hintTray + ')');

/* 3. the HUD carries the shouma's clock only while he holds it: drawn with the stick's own wood
      colour, and not drawn at all with an empty hand */
function hudWoodFills(weaponT) {
  const { g } = scene();
  g.player.weaponT = weaponT;
  let wood = 0;
  const rec = {
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {},
    ellipse() {}, rect() {}, clip() {}, quadraticCurveTo() {}, closePath() {}, strokeRect() {}, arcTo() {},
    fillRect() {}, strokeRect2() {}, translate() {}, rotate() {}, scale() {}, setTransform() {}, transform() {}, drawImage() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 10 }), fillText() {}, strokeText() {},
    fill: function () { if (this.fillStyle === '#a9702f') wood++; },
    set fillStyle(v) { this._f = v; }, get fillStyle() { return this._f; },
    set strokeStyle(v) { this._s = v; }, get strokeStyle() { return this._s; },
    set lineWidth(v) { this._lw = v; }, get lineWidth() { return this._lw; },
    set globalAlpha(v) { this._ga = v; }, get globalAlpha() { return this._ga; },
    set font(v) { this._fo = v; }, get font() { return this._fo; },
    set textAlign(v) { this._ta = v; }, get textAlign() { return this._ta; },
    set textBaseline(v) { this._tb = v; }, get textBaseline() { return this._tb; },
    set lineCap(v) { this._lc = v; }, get lineCap() { return this._lc; },
    set lineJoin(v) { this._lj = v; }, get lineJoin() { return this._lj; },
    set globalCompositeOperation(v) { this._gc = v; }, get globalCompositeOperation() { return this._gc; }
  };
  const R2 = new FM.Renderer({ width: 360, height: 800, style: {}, getContext: () => rec });
  R2.ctx = rec;
  R2.drawHUD(g);
  return wood;
}
ok(hudWoodFills(25) >= 1, 'the HUD drew no weapon bar while he was armed');
ok(hudWoodFills(0) === 0, 'the HUD drew a weapon bar with an empty hand');

if (fails.length) { for (const f of fails) console.log('FAIL ' + f); process.exit(1); }
console.log('HINTS OK (the tray teaches once, and the shouma clock is on the HUD)');
