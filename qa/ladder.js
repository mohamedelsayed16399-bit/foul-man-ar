/* The ladder: four players, one table.
   masher    - punches, never moves, never guards (sim-waves.js mash)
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
  ['perfect', campaign({ botSkill: 'perfect' })]
];
console.log('player   | wins  | hp end | hits | parries | died at');
for (const [name, r] of rows) {
  if (name === 'masher') console.log('masher   | ' + String(r.wins + '/' + r.n).padEnd(5) + ' |    -   |   -  |    -    | avg wave ' + r.wave.toFixed(2));
  else console.log(name.padEnd(8) + ' | ' + String(r.wins + '/' + r.n).padEnd(5) + ' | ' + r.hp.toFixed(0).padStart(5) + '% | ' + r.hits.toFixed(1).padStart(4) + ' | ' + r.par.toFixed(1).padStart(7) + ' | ' + r.at);
}
