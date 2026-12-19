/* The thrown slipper.

   The thrower's projectile was a real 6-damage threat in the engine and was never drawn: the
   player lost health to an empty street. This round draws it, and this check proves the drawing
   is the same object the engine is simulating - not a decoration near it.

   The strong claim is the last one: every point of damage a thrown object deals lands on a frame
   where that object was on screen, at the player's position. Damage from nothing cannot pass.

   The arena is pinned too: the throw's flight time is measured across it, so a wider or narrower
   arena changes what "long enough to read" means. An audit narrowed it by 18 px and this file caught
   that one by luck; it now says so on purpose.

   Run: node check-proj.js            (exit 0 = drawn == simulated, and no hit from an unseen object)
        node check-proj.js --nodraw   (positive control: the drawing is removed; the same
                                       assertions must then fail)
        node check-proj.js --moved    (positive control: the arena is moved at runtime; the geometry
                                       pin must fail) */
const G = require('../src/game.js');
const FM = G.FM || G;
globalThis.FM = FM;

const NODRAW = process.argv.includes('--nodraw');

const ctxStub = new Proxy({}, { get: (o, k) => (k === 'createLinearGradient' || k === 'createRadialGradient')
  ? () => ({ addColorStop() {} }) : (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
function fakeCanvas() { return { width: 0, height: 0, style: {}, getContext: () => ctxStub }; }
globalThis.document = { createElement: () => fakeCanvas(), documentElement: {}, body: {} };
globalThis.window = { innerWidth: 360, innerHeight: 800, devicePixelRatio: 2, addEventListener() {}, requestAnimationFrame() {} };
globalThis.window.FM = FM;
require('../src/render.js');
const R = new FM.Renderer(fakeCanvas());
if (NODRAW) R.drawProjectiles = function () { this.projDraws = []; };   // the control

const DT = 1 / 60;
const fails = [];
const MOVED = process.argv.includes('--moved');
if (MOVED) FM.ARENA_R = 264;
if (FM.ARENA_L !== 78 || FM.ARENA_R !== 282) fails.push('the arena is ' + FM.ARENA_L + '..' + FM.ARENA_R + ', the throw was measured at 78..282');
const ok = (c, m) => { if (!c) fails.push(m); };

function fresh() {
  const g = new FM.Engine({ seed: 5, bot: false });
  g.start();
  g.wavePhase = 'idle'; g.enemies = []; g.waveQueue = [];
  g.input.x = 0; g.input.z = 0;
  return g;
}

/* --- 1: for the whole flight, drawn position == simulated position ----------------------- */
{
  const g = fresh();
  const p = g.player;
  p.x = 300; p.z = 0.2;                       // out of the flight line: this run measures the drawing
  g.spawnProjectile({ x: 100, z: 0.55, face: 1, def: { dmg: 6 } });
  let frames = 0, drawnFrames = 0, worst = 0, badY = 0;
  for (let i = 0; i < 200; i++) {
    const live = g.projectiles.filter(pr => pr.live);
    if (!live.length) break;
    frames++;
    R.drawProjectiles(g);
    const d = R.projDraws || [];
    if (d.length === live.length) drawnFrames++;
    for (let k = 0; k < Math.min(d.length, live.length); k++) {
      const dx = Math.abs(d[k].x - live[k].x), dz = Math.abs(d[k].z - live[k].z);
      worst = Math.max(worst, dx, dz);
      // the play area, under the hud panel and above the controls: the object must be inside it
      if (!(d[k].y > 96 && d[k].y < 700)) badY++;
    }
    g.step(DT);
  }
  console.log('flight: ' + frames + ' frames alive, drawn on ' + drawnFrames + ', worst position gap ' + worst.toFixed(3) + ' px, frames outside the play area ' + badY);
  ok(frames >= 20, 'the slipper must be in the air long enough to read, got ' + frames + ' frames');
  ok(drawnFrames === frames, 'every live frame must be drawn, ' + drawnFrames + '/' + frames);
  ok(worst === 0, 'the drawn object must be exactly where the engine says, worst gap ' + worst);
  ok(badY === 0, 'the object must stay inside the play area, ' + badY + ' frames outside it');
}

/* --- 2: it is drawn at the depth it will hit on ----------------------------------------- */
{
  const g = fresh();
  g.player.x = 300;
  g.spawnProjectile({ x: 120, z: 0.68, face: 1, def: { dmg: 6 } });
  R.drawProjectiles(g);
  const d = (R.projDraws || [])[0];
  ok(!!d, 'the slipper must be drawn');
  if (d) {
    // it must be in the air, on its own depth line: knee height up to shoulder height
    // the band comes from the depth the projectile actually flies on, read back from the engine:
    // the old 0.68 was a copy of the player's spawn depth, so it went stale the moment the fight
    // floor moved and it started failing on a drawing that was right
    const pz = g.projectiles[0].z;
    const gy = FM.feetY(pz), s = FM.depthScale(pz);
    const low = gy - 90 * s, high = gy - 30 * s;
    ok(d.y > low && d.y < high, 'it must fly between knee and shoulder height on its own depth line, y=' + d.y.toFixed(1) + ' not in ' + low.toFixed(1) + '..' + high.toFixed(1));
  }
}

/* --- 3: no damage from an object that is not on screen ---------------------------------- */
{
  const g = fresh();
  const p = g.player;
  p.x = 200; p.z = 0.5; p.hp = 120; p.maxHp = 120; p.iframes = 0;
  g.spawnProjectile({ x: 60, z: 0.5, face: 1, def: { dmg: 6 } });
  let hits = 0, unseen = 0;
  for (let i = 0; i < 200; i++) {
    const before = p.hp;
    const live = g.projectiles.filter(pr => pr.live);
    R.drawProjectiles(g);
    const drawn = (R.projDraws || []).slice();
    if (!live.length) break;
    g.step(DT);
    if (p.hp < before) {
      hits++;
      // the player never sees the frame the blow resolves on: what they see is the frame before.
      // the object must have been on screen there, inside the hit box plus one frame of travel.
      const step = 430 / 60 + 1;
      const seen = drawn.some(d => Math.abs(d.x - p.x) < 20 + step && Math.abs(d.z - p.z) < 0.2);
      if (!seen) unseen++;
    }
  }
  console.log('flight into the player: ' + hits + ' hit(s), ' + unseen + ' of them from an object that was not on screen the frame before');
  ok(hits === 1, 'the slipper must actually connect when it is on the player\'s line, got ' + hits);
  ok(unseen === 0, 'no damage may land from an object that was not on screen the frame before, ' + unseen);
}

if (NODRAW) {
  if (fails.length === 0) { console.log('PROJECTILE CONTROL DID NOT FAIL: the check is blind'); process.exit(1); }
  console.log('PROJECTILE CONTROL OK (' + fails.length + ' checks fail without the drawing, as they must)');
  process.exit(0);
}
if (fails.length) {
  console.log('PROJECTILE FAIL');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log('PROJECTILE OK');
