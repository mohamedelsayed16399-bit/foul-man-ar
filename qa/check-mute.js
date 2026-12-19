/* Muting the game.

   There was no way to silence it: the sounds are synth-only, and a phone in public has no volume
   control that belongs to the game. The pause panel now carries a sound switch, and the choice is
   remembered between runs.

   Run: node check-mute.js            (exit 0 = the switch silences every voice, and says which way)
        node check-mute.js --nomute   (positive control: the switch does nothing, and the
                                       assertions here must then fail) */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

const NOMUTE = process.argv.includes('--nomute');
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

let nodes = 0;
class FakeCtx {
  constructor() { this.sampleRate = 48000; this.currentTime = 0; this.destination = {}; }
  _p() { return { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }; }
  createGain() { nodes++; return { gain: this._p(), connect() {} }; }
  createBiquadFilter() { nodes++; return { type: '', frequency: this._p(), Q: this._p(), connect() {} }; }
  createOscillator() { nodes++; return { type: '', frequency: this._p(), connect() {}, start() {}, stop() {} }; }
  createBuffer(ch, n) { nodes++; const d = new Float32Array(n); return { length: n, getChannelData: () => d }; }
  createBufferSource() { nodes++; return { buffer: null, connect() {}, start() {} }; }
}
const ctx = new FakeCtx();
globalThis.window = { AudioContext: function () { return ctx; }, addEventListener() {} };

const drawn = [];
const ctxStub = new Proxy({
  fillText: (s, x, y) => drawn.push(String(s)),
  strokeText: (s, x, y) => drawn.push(String(s)),
  measureText: () => ({ width: 20 }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => ctxStub }; }
globalThis.document = { createElement: () => fakeCanvas(), documentElement: {}, body: {} };
globalThis.window.FM = FM;
require('../src/render.js');
const R = new FM.Renderer(fakeCanvas());
const Sfx = FM.Sfx;
Sfx.init();

/* the switch, exactly as the page flips it */
function flip() {
  if (NOMUTE) return;                      // the control: the switch is dead
  Sfx.on = !Sfx.on;
}

/* --- 1: on, sound is made; off, silence ------------------------------------------------ */
{
  Sfx.on = true; nodes = 0;
  Sfx.hit(0.6, 'light'); Sfx.whoosh(); Sfx.ko();
  const loud = nodes;
  Sfx.on = false; nodes = 0;
  Sfx.hit(0.6, 'light'); Sfx.whoosh(); Sfx.ko(); Sfx.parry(); Sfx.coin(); Sfx.horn(); Sfx.tell();
  const silent = nodes;
  console.log('nodes built: on ' + loud + ', muted ' + silent);
  ok(loud > 0, 'with sound on, a hit must build audio nodes, got ' + loud);
  ok(silent === 0, 'muted must build nothing at all, got ' + silent);
}

/* --- 2: the switch flips, and the panel says which way --------------------------------- */
{
  Sfx.on = true;
  flip();
  const afterOff = Sfx.on;
  flip();
  const afterOn = Sfx.on;
  console.log('switch: on -> ' + afterOff + ' -> ' + afterOn);
  ok(afterOff === false, 'the switch must mute, got ' + afterOff);
  ok(afterOn === true, 'the switch must unmute, got ' + afterOn);

  const g = new FM.Engine({ seed: 2, bot: false });
  g.start(); g.pause();
  drawn.length = 0; Sfx.on = true; R.drawPaused(g);
  const onLabel = drawn.some(s => s.indexOf('الصوت شغال') >= 0);
  const offLabel1 = drawn.some(s => s.indexOf('الصوت مقفول') >= 0);
  drawn.length = 0; Sfx.on = false; R.drawPaused(g);
  const offLabel = drawn.some(s => s.indexOf('الصوت مقفول') >= 0);
  const onLabel2 = drawn.some(s => s.indexOf('الصوت شغال') >= 0);
  console.log('panel label: on -> ' + (onLabel ? 'شغال' : (offLabel1 ? 'مقفول' : '?') ) + ', off -> ' + (offLabel ? 'مقفول' : (onLabel2 ? 'شغال' : '?')));
  ok(onLabel && !offLabel1, 'the panel must say the sound is on when it is on');
  ok(offLabel && !onLabel2, 'the panel must say the sound is off when it is off');
}

/* --- 3: the switch sits inside the pause panel, not on another control ------------------ */
{
  const u = FM.UI.mute;
  ok(!!u && u.r >= 12, 'the mute switch must have a real hit radius');
  if (u) {
    // r128 took the restart off the pause panel entirely, so the list holds what is actually
    // drawn there: a check that walks a deleted button is a check that cannot run
    const others = [FM.UI.pauseResume].filter(Boolean);
    const clash = others.some(o => Math.hypot(o.x - u.x, o.y - u.y) < o.r + u.r + 6);
    ok(!clash, 'the mute switch must not overlap the other two buttons');
    ok(u.y + u.r < 700, 'the mute switch must stay above the controls');
  }
}

if (NOMUTE) {
  if (fails.length === 0) { console.log('MUTE CONTROL DID NOT FAIL: the check is blind'); process.exit(1); }
  console.log('MUTE CONTROL OK (' + fails.length + ' checks fail with a dead switch, as they must)');
  process.exit(0);
}
if (fails.length) {
  console.log('MUTE FAIL');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log('MUTE OK');
