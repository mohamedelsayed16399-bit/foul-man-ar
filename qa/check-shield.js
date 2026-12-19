/* The tray.

   Every other enemy in the game can be beaten by pressing punch. The man behind the tray cannot:
   a light hit that arrives on the side he is facing rings off the steel and costs him nothing, so
   the player has to use the heavy (which knocks it aside for a beat) or walk round him. That is a
   change in how a fight plays, and it only exists if the engine really refuses the damage.

   This check asks the ENGINE, not the drawing: it lands hits and reads the health back.

   Run: node check-shield.js            (exit 0 = the tray blocks, breaks, and can be walked round)
        node check-shield.js --noshield (positive control: the def loses its shield, and the
                                         first assertion here must then fail) */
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

const NOSHIELD = process.argv.includes('--noshield');
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

function scene(px, face) {
  const g = new FM.Engine({ seed: 3, bot: false });
  g.start();
  g.wavePhase = 'idle'; g.enemies = []; g.waveQueue = [];
  const e = FM.makeEnemy('tray', 4, () => 0.5);
  e.x = 180; e.z = 0; e.state = 'idle';
  e.face = face;                                  // 1 = he is facing right, i.e. toward a player at x>180
  if (NOSHIELD) delete e.def.shield;               // the control
  g.enemies.push(e);
  g.player.x = px; g.player.z = 0; g.player.face = px > 180 ? 1 : -1; g.player.hp = 200;
  g.texts.length = 0;
  return { g, e };
}

/* 1. a light punch on the tray does nothing */
let { g, e } = scene(160, -1);                     // player on his left, he faces left: frontal
const hp0 = e.hp;
const dealt = g.hitEnemy(e, 10, { kb: 60, hs: 0.04 });
ok(dealt === 0, 'a light hit on the tray dealt ' + dealt + ' (want 0)');
ok(e.hp === hp0, 'a light hit took health off through the tray: ' + hp0 + ' -> ' + e.hp);
ok(g.texts.some(t => t.txt === 'صاج'), 'nothing told the player the hit was blocked (no صاج text)');

/* 2. the heavy knocks the tray aside and lands */
({ g, e } = scene(160, -1));
const hp1 = e.hp;
const d2 = g.hitEnemy(e, 10, { kb: 90, hs: 0.10 });
ok(d2 > 0, 'the heavy did not land: ' + d2);
ok(e.hp < hp1, 'the heavy took no health: ' + hp1 + ' -> ' + e.hp);
ok(e.shieldDown > 0, 'the heavy did not knock the tray aside (shieldDown=' + e.shieldDown + ')');

/* 3. while the tray is down, a light hit lands too - that is the player's window */
const hp2 = e.hp;
const d3 = g.hitEnemy(e, 10, { kb: 60, hs: 0.04 });
ok(d3 > 0 && e.hp < hp2, 'a light hit in the window did not land: ' + d3);

/* 4. the window closes again */
for (let i = 0; i < 70; i++) g.step(1 / 60);
ok(e.shieldDown === 0, 'the window never closed (shieldDown=' + e.shieldDown + ')');
const hp3 = e.hp;
const d4 = g.hitEnemy(e, 10, { kb: 60, hs: 0.04 });
ok(d4 === 0 && e.hp === hp3, 'after the window the tray stopped blocking: dealt ' + d4);

/* 5. pressure opens it too: three blocked lights knock the tray aside for a beat, so a player with
      no heavy energy can still get through instead of standing there forever */
({ g, e } = scene(160, -1));
let opened = 0;
for (let i = 0; i < 3; i++) { FM.Buzz.reset(); g.hitEnemy(e, 8, { kb: 40, hs: 0.03 }); if (e.shieldDown > 0) opened = i + 1; }
ok(opened === 3, 'three blocked punches did not knock the tray aside (opened at ' + opened + ')');

/* 6. and he can be walked round: a light hit from behind lands */
({ g, e } = scene(210, -1));                       // player on his right, he faces left: from behind
const hp4 = e.hp;
const d5 = g.hitEnemy(e, 10, { kb: 60, hs: 0.04 });
ok(d5 > 0 && e.hp < hp4, 'a hit from behind was still blocked: dealt ' + d5);

if (fails.length) { for (const f of fails) console.log('FAIL ' + f); process.exit(1); }
console.log('SHIELD OK (light blocked, heavy breaks, window opens and closes, back is open)');
