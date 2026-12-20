/* The ladder: four players, one table.
   masher    - punches, never moves, never guards (sim-waves.js mash)
   guard     - guards every attack a real reaction ahead of it, never times a parry
   noguard   - moves and fights well, never guards
   mid       - moves and fights well, guards half the attacks, guards early (chip, no parry)
   perfect   - moves and fights well, guards so the block lands inside the parry window
   node ladder.js [seeds] */
const G = require('../src/game.js');
const FM = G.FM || G;
const SEEDS = Number(process.argv[2] || 40);
const DT = 1 / 60;

function campaign(opts) {
  let wins = 0, hp = 0, hits = 0, par = 0, n = 0, at = [];
  for (let s = 1; s <= SEEDS; s++) {
    const g = new FM.Engine(Object.assign({ seed: s * 13, bot: true }, opts));
    g.start(); g.state = 'play';
    let k = 0;
    while (k++ < 60 * 400) {
      g.step(DT);
      if (g.state === 'upgrade') g.chooseUpgrade(0);
      if (g.state === 'gameover' || g.state === 'victory') break;
    }
    n++; hp += Math.max(0, g.player.hp) / g.player.maxHp;
    hits += g.stats.hitsTaken; par += g.stats.parries;
    if (g.state === 'victory') wins++; else at.push(g.wave);
  }
  return { wins, n, hp: 100 * hp / n, hits: hits / n, par: par / n, at: at.join(',') };
}

function masher() {
  let wins = 0, n = 0, waves = 0;
  for (let s = 1; s <= SEEDS; s++) {
    const g = new FM.Engine({ seed: s * 13, bot: false });
    g.start(); g.state = 'play';
    let k = 0, tap = 0;
    while (k++ < 60 * 400) { tap += DT; if (tap >= 0.35) { tap = 0; g.pressStart(); } g.step(DT); if (g.state === 'upgrade') g.chooseUpgrade(0); if (g.state === 'gameover' || g.state === 'victory') break; }
    n++; waves += g.wave; if (g.state === 'victory') wins++;
  }
  return { wins, n, wave: waves / n };
}

const rows = [
  ['masher', masher()],
  ['noguard', campaign({ botSkill: 'mid', botGuard: 0 })],
  ['mid', campaign({ botSkill: 'mid', botGuard: 0.5 })],
  // the player who guards correctly without timing a parry: the guard goes up a real reaction
  // before the blow (0.34 s), not on the first frame of the wind-up. Measured on r147 over 120
  // seeds: random 47%, guards early 50%, guards right 59%, parry 71%.
  ['guard', campaign({ botSkill: 'perfect', botGuardLead: 0.34 })],
  ['perfect', campaign({ botSkill: 'perfect' })]
];
console.log('player   | wins  | hp end | hits | parries | died at');
for (const [name, r] of rows) {
  if (name === 'masher') console.log('masher   | ' + String(r.wins + '/' + r.n).padEnd(5) + ' |    -   |   -  |    -    | avg wave ' + r.wave.toFixed(2));
  else console.log(name.padEnd(8) + ' | ' + String(r.wins + '/' + r.n).padEnd(5) + ' | ' + r.hp.toFixed(0).padStart(5) + '% | ' + r.hits.toFixed(1).padStart(4) + ' | ' + r.par.toFixed(1).padStart(7) + ' | ' + r.at);
}

/* A human, not a metronome. The masher above taps on an exact 0.35 s grid and never misses, which is
   why it reaches wave 3 in every attempt while a real first-time player died in wave 1 after 16 s
   with one kill. This rung is the same player with the things a hand actually does: at most four
   taps a second, 15% of them landing on nothing, a 200-300 ms pause the first time he looks at a new
   man, and the odd 50-100 ms hitch between punches. He does not move and he does not guard. */
function human(seed) {
  const g = new FM.Engine({ seed: seed, bot: false });
  g.start(); g.state = 'play';
  const r = FM.mulberry32((seed ^ 0x5bf03635) >>> 0);
  let t = 0, nextTap = 0.35, reactUntil = 0.35 + 0.2 + r() * 0.1, pauseUntil = 0, lastKey = null, k = 0;
  while (k++ < 60 * 400) {
    const live = g.enemies.filter(e => !e.dead);
    const near = live.sort((a, b) => Math.abs(a.x - g.player.x) - Math.abs(b.x - g.player.x))[0];
    const key = near ? near.type + ':' + Math.round(near.x / 24) : null;
    if (key !== lastKey) { lastKey = key; reactUntil = Math.max(reactUntil, t + 0.2 + r() * 0.1); }
    if (t >= nextTap && t >= reactUntil && t >= pauseUntil) {
      if (r() >= 0.15) g.pressStart();          // 15% of the taps land on nothing
      nextTap = t + 0.25 + r() * 0.08;          // 3-4 taps a second at most
      if (r() < 0.15) pauseUntil = nextTap + 0.05 + r() * 0.05;
    }
    g.step(1 / 60); t += 1 / 60;
    if (g.state === 'upgrade') g.chooseUpgrade(0);
    if (g.state === 'gameover' || g.state === 'victory') break;
  }
  return { wave: g.wave, win: g.state === 'victory', kills: g.stats.kills, score: g.score };
}

const humanRows = [];
for (let s = 1; s <= SEEDS; s++) humanRows.push(human(s * 13));
const hw = {};
for (const h of humanRows) hw[h.wave] = (hw[h.wave] || 0) + 1;
const hReach3 = humanRows.filter(h => h.wave >= 3).length;
const hWin = humanRows.filter(h => h.win).length;
console.log('human    | ' + String(hWin + '/' + humanRows.length).padEnd(5) + ' |    -   |   -  |    -    | avg wave ' +
  (humanRows.reduce((a, h) => a + h.wave, 0) / humanRows.length).toFixed(2) +
  ', wave 1 deaths ' + (hw[1] || 0) + ', reached wave 3 ' + hReach3 + '/' + humanRows.length +
  ' (' + Math.round(100 * hReach3 / humanRows.length) + '%), waves ' + JSON.stringify(hw));
