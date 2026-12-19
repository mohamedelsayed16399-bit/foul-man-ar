/* Hunt the hang on purpose.
   A wave can stall: the player and the last man cannot finish each other, and the player stands in an
   empty street with nothing to do. It is rare and seed-dependent, which is why two unrelated tuning
   changes each made it reachable without causing it. So this file builds the states that could cause
   it and asserts every one of them resolves inside a cap.

   Run: node hunt-stall.js          exit 0 = every state resolves
        node hunt-stall.js --freeze  control: enemies are pinned in place, and the hunt must fail */
const G = require('../src/game.js');
const FM = G.FM || G;
const FREEZE = process.argv.includes('--freeze');
const LEGACY = process.argv.includes('--legacy');
if (LEGACY) { FM.LEGACY_ENTER = true; FM.LEGACY_CHIP = true; }   // the controls: the two old behaviours
const CAP = 40;            // seconds a single constructed state may take to resolve

function spawn(E, type, x, z) {
  const e = FM.makeEnemy(type, E.wave, () => 0.5);
  e.x = x; e.z = z; e.state = 'chase'; e.t = 0;
  E.enemies.push(e);
  return e;
}

function make(seed) {
  const E = new FM.Engine({ seed });
  E.start(); E.state = 'play';
  E.enemies.length = 0; E.waveQueue.length = 0;
  E.wavePhase = 'idle';
  return E;
}

// the scenarios: each returns a set-up engine and a name
const CASES = [
  ['apart across the arena', 7, (E) => { E.player.x = FM.ARENA_L + 12; spawn(E, 'thug', FM.ARENA_R - 12, 0.30); }],
  ['apart in depth', 11, (E) => { E.player.x = 180; E.player.z = 0.05; spawn(E, 'thug', 180, 0.52); }],
  ['enemy at the far wall', 13, (E) => { E.player.x = FM.ARENA_L + 12; spawn(E, 'thug', FM.ARENA_R - 2, 0.30); }],
  ['player at the far wall', 17, (E) => { E.player.x = FM.ARENA_R - 12; spawn(E, 'thug', FM.ARENA_L + 2, 0.30); }],
  ['enemy behind the player', 19, (E) => { E.player.x = 200; spawn(E, 'thug', 120, 0.30); }],
  ['two corners', 23, (E) => { E.player.x = FM.ARENA_L + 12; E.player.z = 0.05; spawn(E, 'thug', FM.ARENA_R - 12, 0.52); }],
  ['thrower far away', 29, (E) => { E.player.x = FM.ARENA_L + 12; spawn(E, 'thrower', FM.ARENA_R - 12, 0.30); }],
  ['thrower in wave 2', 31, (E) => { E.wave = 2; E.player.x = FM.ARENA_L + 12; spawn(E, 'thrower', FM.ARENA_R - 12, 0.30); }],
  // the one that actually hung the fight on seed 4242: two men walking in to the same mark, one body
  // width apart, each shoving the other back exactly as far as he walks
  // the player stands at the far wall and does nothing, which is what the bot did on seed 4242: the
  // wave has to come to him. With entering men shoved by the separation this never resolves.
  ['two men entering together', 37, (E) => {
    E.player.x = FM.ARENA_R - 12;
    for (const x of [80, 124]) { const e = spawn(E, 'thug', x, 0.46); e.state = 'enter'; e.t = 0; }
  }, true]
];

function run(name, seed, setup, passive) {
  const E = make(seed);
  setup(E);
  if (FREEZE) for (const e of E.enemies) e.def = Object.assign({}, e.def, { spd: 0, spz: 0 });
  const t0 = E.time;
  let frames = 0;
  while (frames++ < 60 * CAP) {
    if (E.state === 'upgrade' || E.state === 'victory') return { name, ok: true, why: 'wave ended at ' + (E.time - t0).toFixed(1) + ' s' };
    if (E.state === 'gameover') return { name, ok: true, why: 'player lost at ' + (E.time - t0).toFixed(1) + ' s' };
    const live = E.enemies.filter(e => !e.dead);
    if (!live.length) return { name, ok: true, why: 'last man down at ' + (E.time - t0).toFixed(1) + ' s' };
    // a player who fights: walks at the nearest man and punches on a tap
    const p = E.player;
    live.sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x));
    const e = live[0];
    E.input.x = (!passive && passive !== 'block' && Math.abs(e.x - p.x) > 24) ? Math.sign(e.x - p.x) : 0;
    E.input.z = (!passive && passive !== 'block' && Math.abs(e.z - p.z) > 0.05) ? Math.sign(e.z - p.z) : 0;
    E.input.punch = passive !== 'block';
    E.input.heavy = false;
    E.input.block = passive === 'block';
    if (frames % 7 === 0) E.input.tapPunch = true;
    E.step(1 / 60);
  }
  const live = E.enemies.filter(e => !e.dead);
  return { name, ok: false, why: 'still running after ' + CAP + ' s; ' + live.map(e => e.type + '@' + Math.round(e.x) + ',' + e.z.toFixed(2) + ' ' + e.state).join(' ') + '; player ' + Math.round(E.player.x) + ',' + E.player.z.toFixed(2) };
}

// the guard-forever state: a player on low health holding block. With flat chip this never resolves -
// measured, a bot at 22 hp blocked a thrower for 125 s and the wave could neither end nor be lost.
CASES.push(['blocking on low hp', 41, (E) => {
  E.player.x = 140; E.player.z = 0.32; E.player.hp = 22;
  spawn(E, 'thug', 92, 0.34);
}, 'block']);

const rows = CASES.map(c => run(c[0], c[1], c[2], c[3]));
for (const r of rows) console.log((r.ok ? 'ok   ' : 'HANG ') + r.name.padEnd(24) + ' ' + r.why);
const hangs = rows.filter(r => !r.ok).length;
if (FREEZE) {
  if (hangs === 0) { console.log('CONTROL DID NOT FAIL: the hunt cannot see frozen enemies'); process.exit(1); }
  console.log('CONTROL OK (' + hangs + ' states hang with enemies pinned)');
  process.exit(0);
}
if (hangs) { console.log('HUNT FAIL (' + hangs + ' of ' + rows.length + ' states never resolve)'); process.exit(1); }
console.log('HUNT OK (every constructed state resolves inside ' + CAP + ' s)');
