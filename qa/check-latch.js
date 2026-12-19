/* Nothing the player holds may stay held after they let go.
   The common defect in this family of games: an input value is assigned when a control goes down and
   nothing assigns it again when it comes up, so the last value latches and the character walks, or
   punches, or blocks forever. This holds every input the game reads, releases it, and asserts the
   value is zero on the next frame:

     keyboard   a/d/left/right (across), w/s/up/down (depth), j/z (punch), k/x (heavy), l/c/shift (block)
     touch      the punch, heavy and block buttons, and the joystick under the thumb
     lost focus the browser taking the window mid-hold - alt-tab, a phone call, the tab going hidden

   The control (--legacy) sets FM.LEGACY_LATCH, which restores the old behaviour where only an
   explicit release clears the value, and the lost-focus assertions must fail under it.
   Run: node check-latch.js            exit 0 = nothing latches
        node check-latch.js --legacy   exit non-zero = the control still fails */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

const LEGACY = process.argv.includes('--legacy');
if (LEGACY) FM.LEGACY_LATCH = true;

/* the listeners boot attaches to window and document are recorded here so the check can fire the
   same blur / visibilitychange the browser would, instead of guessing that they were registered */
const winListeners = {}, docListeners = {};
function makeCtx() {
  const t = {
    fillText: () => {}, strokeText: () => {}, measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}), getImageData: () => ({ data: [] }), putImageData() {}, setTransform() {},
    clearRect() {}, arcTo() {}, clip() {}, setLineDash() {}
  };
  return new Proxy(t, { get(o, k) { return k in o ? o[k] : () => {}; }, set(o, k, v) { o[k] = v; return true; } });
}
const ctxStub = makeCtx();
function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => ctxStub, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 800 }) }; }
const theCanvas = fakeCanvas();
const doc = {
  getElementById: () => theCanvas, querySelector: () => theCanvas, createElement: () => fakeCanvas(),
  documentElement: {}, body: { appendChild() {}, classList: { add() {}, remove() {} }, style: {} },
  hidden: false, fonts: { ready: Promise.resolve() },
  addEventListener(t, f) { (docListeners[t] = docListeners[t] || []).push(f); }
};
globalThis.document = doc;
const win = {
  innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, performance: { now: () => Date.now() },
  requestAnimationFrame() {},
  addEventListener(t, f) { (winListeners[t] = winListeners[t] || []).push(f); }
};
globalThis.window = win;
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
const UI = FM.UI;
const g = FM.__game;
g.start(); g.state = 'play';
for (let i = 0; i < 30; i++) g.step(1 / 60);

/* one frame of the input layer, exactly what the loop does before the simulation steps */
function frame() { return FM.__read(); }
function zero(name) {
  const v = frame();
  return v[name] === 0 || v[name] === false;
}

/* --- keyboard: every key the game reads, held then released -------------------------------- */
const KEYMAP = [
  ['left', ['a', 'arrowleft'], 'x', -1], ['right', ['d', 'arrowright'], 'x', 1],
  ['up (into the screen)', ['w', 'arrowup'], 'z', -1], ['down', ['s', 'arrowdown'], 'z', 1]
];
for (const [label, keys, axis, sign] of KEYMAP) {
  for (const k of keys) {
    FM.__key(k, true);
    let v = frame();
    ok(Math.sign(v[axis]) === sign, 'holding ' + k + ' must move ' + axis + ' ' + label + ', read ' + v[axis]);
    FM.__key(k, false);
    v = frame();
    ok(v[axis] === 0, 'releasing ' + k + ' must return ' + axis + ' to 0, read ' + v[axis]);
  }
}
for (const [keys, field] of [[['j', 'z'], 'punch'], [['k', 'x'], 'heavy'], [['l', 'c', 'shift'], 'block']]) {
  for (const k of keys) {
    FM.__key(k, true);
    ok(frame()[field] === true, 'holding ' + k + ' must set ' + field);
    FM.__key(k, false);
    ok(frame()[field] === false, 'releasing ' + k + ' must clear ' + field + ', read ' + frame()[field]);
  }
}
console.log('keyboard: 10 direction keys and 7 attack keys held and released, all zero');

/* --- touch: the three buttons and the stick ------------------------------------------------ */
for (const [btn, field] of [['punch', 'punch'], ['heavy', 'heavy'], ['block', 'block']]) {
  const b = UI[btn];
  FM.__hold(b.x, b.y, 61);
  ok(frame()[field] === true, 'holding the ' + btn + ' button must set ' + field);
  FM.__release(b.x, b.y, 61);
  ok(frame()[field] === false, 'lifting off the ' + btn + ' button must clear ' + field + ', read ' + frame()[field]);
}
FM.__hold(UI.joy.x, UI.joy.y, 62);
FM.__move(UI.joy.x + 40, UI.joy.y, 62);
const held = frame();
ok(Math.abs(held.x) > 0.1, 'dragging the stick must steer, read x=' + held.x);
FM.__release(UI.joy.x + 40, UI.joy.y, 62);
const letGo = frame();
ok(letGo.x === 0 && letGo.z === 0, 'lifting the thumb off the stick must stop the walk, read x=' + letGo.x + ' z=' + letGo.z);
console.log('touch: punch, heavy, block and the stick held and lifted, all zero');

/* --- lost focus: the release that never comes ---------------------------------------------- */
ok((winListeners.blur || []).length > 0, 'boot must register a blur handler - without it a held key has no way to clear');
ok((docListeners.visibilitychange || []).length > 0, 'boot must register a visibilitychange handler - a hidden tab gets no keyup');

function loseFocus() {
  FM.__key('d', true); FM.__key('j', true);
  FM.__hold(UI.block.x, UI.block.y, 63);
  FM.__hold(UI.joy.x, UI.joy.y, 64);
  FM.__move(UI.joy.x - 40, UI.joy.y, 64);
  frame();                                     // the player is walking, punching and blocking
  for (const f of (winListeners.blur || [])) f({ type: 'blur' });
  for (const f of (docListeners.visibilitychange || [])) f({ type: 'visibilitychange' });
  return frame();
}
let after = loseFocus();
ok(after.x === 0, 'losing the window mid-walk must stop the walk, read x=' + after.x);
ok(after.punch === false, 'losing the window mid-punch must drop the punch, read ' + after.punch);
ok(after.block === false, 'losing the window while blocking must drop the block, read ' + after.block);
ok(after.z === 0, 'losing the window must not leave depth, read z=' + after.z);
console.log('lost focus mid-hold: x=' + after.x + ' z=' + after.z + ' punch=' + after.punch + ' block=' + after.block);

/* a release that arrives after the clear must not resurrect anything either */
FM.__release(UI.block.x, UI.block.y, 63);
FM.__release(UI.joy.x - 40, UI.joy.y, 64);
const settled = frame();
ok(settled.x === 0 && settled.block === false, 'the stale release must leave the input at zero, read x=' + settled.x + ' block=' + settled.block);

if (fails.length) {
  console.log('LATCH FAIL');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log('LATCH OK (every input the game reads returns to zero when it is let go, and when focus is lost)');
