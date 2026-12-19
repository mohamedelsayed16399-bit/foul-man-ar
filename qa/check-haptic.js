/* The hit in the hand.

   محمد said the hit has to be FELT, not only seen. Sound was already there; the phone was not.
   A landed jab is a tick, a heavy is a thump, a knockdown is a three-beat, and taking one is
   longer than landing one - and none of it may fire when the player has muted the game, or when
   five hits arrive inside half a second (that would be one long buzz, not a flurry).

   This check stubs navigator.vibrate, drives the real engine, and reads the patterns back.

   Run: node check-haptic.js            (exit 0 = every impact is felt, and only when it should be)
        node check-haptic.js --nobuzz   (positive control: the call is removed, and the first
                                         assertion here must then fail) */
const calls = [];
// node ships its own read-only `navigator`, so it has to be replaced, not assigned over
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { vibrate: (p) => { calls.push(p); return true; } }
});

const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => ctxStub }; }
const ctxStub = new Proxy({}, { get: (o, k) => (k === 'createLinearGradient' || k === 'createRadialGradient')
  ? () => ({ addColorStop() {} }) : (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document = { createElement: () => fakeCanvas(), documentElement: {}, body: {} };
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {} };
globalThis.window.FM = FM;

const NOBUZZ = process.argv.includes('--nobuzz');
if (NOBUZZ) FM.Buzz.play = function () { return false; };   // the control

const Sfx = FM.Sfx || null;
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

function game() {
  const g = new FM.Engine({ seed: 7, bot: false });
  g.start();
  g.wavePhase = 'idle'; g.enemies = []; g.waveQueue = [];
  FM.Buzz.reset();
  calls.length = 0;
  return g;
}
function dummy(g) {
  const e = FM.makeEnemy('thug', 40, () => 0.5);
  e.x = 180; e.z = 0; e.hp = 400; e.state = 'idle'; e.def = e.def || {};
  e.def.h = e.def.h || 126; e.def.kbr = e.def.kbr || 1;
  g.enemies.push(e);
  g.player.x = 160; g.player.z = 0; g.player.face = 1; g.player.hp = 200;
  return e;
}

/* 1. a landed jab is felt */
let g = game(); let e = dummy(g);
g.hitEnemy(e, 8, { kb: 60, hs: 0.04 });
ok(calls.length === 1, 'a landed jab did not buzz (calls=' + calls.length + ')');
ok(calls[0] === 9, 'a jab should be a 9 ms tick, got ' + JSON.stringify(calls[0]));

/* 2. a heavy is heavier than a jab */
g = game(); e = dummy(g);
g.hitEnemy(e, 18, { kb: 90, hs: 0.10 });
ok(calls.length === 1 && calls[0] === 18, 'a heavy hit should be 18 ms, got ' + JSON.stringify(calls));

/* 3. a knockdown is a pattern the hand can count, not one thump */
g = game(); e = dummy(g);
g.hitEnemy(e, 30, { kb: 140, hs: 0.12, knockdown: true });
ok(Array.isArray(calls[0]) && calls[0].length === 3, 'a knockdown should be a three-beat, got ' + JSON.stringify(calls[0]));

/* 4. the mute switch silences the hand too */
g = game(); e = dummy(g);
const wasOn = FM.Sfx ? FM.Sfx.on : true;
if (FM.Sfx) FM.Sfx.on = false;
g.hitEnemy(e, 8, { kb: 60, hs: 0.04 });
if (FM.Sfx) FM.Sfx.on = wasOn;
ok(calls.length === 0, 'muted game still buzzed ' + calls.length + ' time(s)');

/* 5. a flurry is a flurry: five hits inside one frame cannot be five separate buzzes */
g = game(); e = dummy(g);
for (let i = 0; i < 5; i++) g.hitEnemy(e, 6, { kb: 40, hs: 0.03 });
ok(calls.length <= 2, 'five hits in one frame produced ' + calls.length + ' buzzes (want <= 2)');

/* 6. taking one is longer than landing one */
g = game(); e = dummy(g);
g.hitEnemy(e, 8, { kb: 60, hs: 0.04 });
const landing = calls[0];
calls.length = 0;
FM.Buzz.reset();
g.hitPlayer(10, e.x, { source: e });
ok(calls.length === 1, 'taking a hit did not buzz');
ok(typeof calls[0] === 'number' && calls[0] > landing, 'taking a hit (' + JSON.stringify(calls[0]) + ') should last longer than landing one (' + landing + ')');

if (fails.length) { for (const f of fails) console.log('FAIL ' + f); process.exit(1); }
console.log('HAPTIC OK (' + (NOBUZZ ? 'control: this must not print' : 'tick / thump / three-beat, mute respected, flurry capped') + ')');
