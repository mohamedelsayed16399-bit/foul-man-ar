/* Is the wave-8 boss a fight or a wall?
   node general-measure.js [seeds] [skill]   -> reach rate, arrival second, hits, who wins */
const G = require('../src/game.js'); const FM = G.FM || G;
const SEEDS = Number(process.argv[2] || 40), SKILL = process.argv[3] || 'mid', DT = 1 / 60;
const rows = [];
for (let s = 1; s <= SEEDS; s++) {
  const g = new FM.Engine({ seed: s * 13, bot: true, botSkill: SKILL, botGuard: SKILL === 'perfect' ? 1 : 0.5 });
  g.start(); g.state = 'play'; g.endless = true;
  let hits = 0, seen = null, dead = null, maxHp = 0, charges = 0, chargeHits = 0, wasCharging = false;
  const origHit = g.hitEnemy.bind(g);
  g.hitEnemy = function (e, d, o) { if (e && e.def && e.def.general && !e.dead) hits++; return origHit(e, d, o); };
  const origPlayerHit = g.hitPlayer.bind(g);
  g.hitPlayer = function (d, x, o) { if (o && o.source && o.source.def && o.source.def.general && o.source.state === 'charge') chargeHits++; return origPlayerHit(d, x, o); };
  let k = 0;
  while (k++ < 60 * 900) {
    g.step(DT);
    if (g.state === 'upgrade') g.chooseUpgrade(0);
    if (g.state === 'gameover' || g.state === 'victory') break;
    const b = g.enemies.find(e => e.def && e.def.general);
    if (b && seen == null) { seen = g.time; maxHp = b.maxHp; }
    if (b) { const ch = b.state === 'charge'; if (ch && !wasCharging) charges++; wasCharging = ch; }
    if (b && b.dead && dead == null) dead = g.time;
  }
  rows.push({ wave: g.wave, seen, maxHp, hits, killed: dead != null, chargeHits, charges, hp: Math.round(100 * Math.max(0, g.player.hp) / g.player.maxHp), state: g.state });
}
const met = rows.filter(r => r.seen != null), beat = met.filter(r => r.killed);
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
console.log('skill ' + SKILL + ', ' + SEEDS + ' seeds, endless');
console.log('met the general: ' + met.length + '/' + SEEDS);
console.log('arrived at: mean ' + mean(met.map(r => r.seen)).toFixed(1) + 's, range ' + (met.length ? Math.min(...met.map(r => r.seen)).toFixed(1) + '-' + Math.max(...met.map(r => r.seen)).toFixed(1) : '-'));
console.log('hits to put him down: mean ' + mean(met.map(r => r.hits)).toFixed(1) + ', range ' + (met.length ? Math.min(...met.map(r => r.hits)) + '-' + Math.max(...met.map(r => r.hits)) : '-'));
console.log('hp ' + (met[0] ? met[0].maxHp : '-') + ', beat him: ' + beat.length + '/' + met.length);
console.log('charges thrown: mean ' + mean(met.map(r => r.charges)).toFixed(1) + ', landed on the player: mean ' + mean(met.map(r => r.chargeHits)).toFixed(1));
console.log('died before wave 8: ' + (SEEDS - met.length) + '/' + SEEDS + '  waves reached: ' + rows.map(r => r.wave).sort((a, b) => a - b).join(','));
