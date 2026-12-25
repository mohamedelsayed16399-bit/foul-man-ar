/* The shouma.

   A length of cane that drops out of a broken crate and stays in the player's hand for 25 seconds.
   It has to change the fight in a way the player can feel: he reaches further than his fist and he
   hits harder, and then it is gone. If the reach or the damage is a drawing and not the engine, the
   weapon is decoration.

   This check asks the ENGINE: it swings at a target that is out of fist range and reads the health.

   Run: node check-weapon.js            (exit 0 = reach, damage and the clock are all real)
        node check-weapon.js --noweapon (positive control: the bonus is removed, and the first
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

const NOWEAPON = process.argv.includes('--noweapon');
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

function scene(dist) {
  const g = new FM.Engine({ seed: 5, bot: false });
  g.start();
  g.wavePhase = 'idle'; g.enemies = []; g.waveQueue = []; g.pickups = [];
  const e = FM.makeEnemy('thug', 1, () => 0.5);
  e.x = 150 + dist; e.z = 0; e.hp = 400; e.state = 'idle';
  g.enemies.push(e);
  g.player.x = 150; g.player.z = 0; g.player.face = 1; g.player.hp = g.player.maxHp;
  if (NOWEAPON) { g.player.weaponT = 0; FM.Engine.prototype.__noWeapon = true; }
  return { g, e };
}

// one swing, stepped until the blow has landed or the swing is over
function swing(g) {
  g.pressStart();
  for (let i = 0; i < 30; i++) g.step(1 / 60);
}

/* 1. with the cane he reaches a man his fist cannot */
let { g, e } = scene(94); // r149 aim assist: fist+step-in reaches ~90, cane must reach past it
const bareHp = e.hp;
swing(g);
ok(e.hp === bareHp, 'a bare fist reached 94 px (it should not): ' + bareHp + ' -> ' + e.hp);

({ g, e } = scene(94));
g.player.weaponT = 25;
if (NOWEAPON) g.player.weaponT = 0;
const armedHp = e.hp;
swing(g);
ok(e.hp < armedHp, 'the shouma did not reach 94 px: ' + armedHp + ' -> ' + e.hp);

/* 2. and it hits harder than the fist on the same target at the same distance */
({ g, e } = scene(60));
const fistDmg = (() => { const h0 = e.hp; swing(g); return h0 - e.hp; })();
({ g, e } = scene(60));
g.player.weaponT = 25;
if (NOWEAPON) g.player.weaponT = 0;
const caneDmg = (() => { const h0 = e.hp; swing(g); return h0 - e.hp; })();
ok(caneDmg > fistDmg, 'the cane did not hit harder: fist ' + fistDmg + ', cane ' + caneDmg);

/* 3. a broken crate can drop one */
({ g, e } = scene(60));
g.props = [{ kind: 'crate', x: 190, z: 0, hp: 1, broken: false, rot: 0, wob: 0 }];
g.player.x = 150; g.player.face = 1;
g.hitEnemy = g.hitEnemy;                        // untouched
let gotStick = false;
for (let i = 0; i < 12 && !gotStick; i++) {
  g.props[0].broken = false; g.pickups.length = 0;
  g.player.weaponT = 0; g.player.x = 150; g.player.state = 'idle'; g.player.atk = null;
  g.pressStart();
  for (let k = 0; k < 30; k++) g.step(1 / 60);
  gotStick = g.pickups.some(k => k.kind === 'shouma');
}
ok(gotStick, 'a broken crate never dropped a shouma in 12 tries');

/* 4. picking it up arms him, and the clock takes it away again */
({ g, e } = scene(60));
g.pickups = [{ x: g.player.x, z: 0, kind: 'shouma', t: 0, life: 16 }];
g.updatePickups(1 / 60);
ok(g.player.weaponT > 20, 'picking it up did not arm him (weaponT=' + g.player.weaponT + ')');
for (let i = 0; i < 26 * 60; i++) g.step(1 / 60);
ok(g.player.weaponT === 0, 'the clock never ran out (weaponT=' + g.player.weaponT + ')');

if (fails.length) { for (const f of fails) console.log('FAIL ' + f); process.exit(1); }
console.log('WEAPON OK (reaches further, hits harder, drops from a crate, and runs out)');
