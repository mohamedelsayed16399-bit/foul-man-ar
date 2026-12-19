/* The instrument, not a gate.

   qa/check-opening.js asks "how long until something happens" and it once read a late first swing as
   dead air. This prints the frames behind that number so the next person does not have to guess what
   the street was doing: per seed, the first swing, the cumulative frames every live enemy spent in
   hit-stun before it, and the longest single hit-stun chain any one enemy suffered.

   Run: node qa/trace-opening.js [seeds]        default 8 seeds, five seconds each

   What it showed on r132: the three seeds with a 0.95 s first swing had zero hit-stun frames, and
   every slow seed was a seed where the player landed punches first. The longest chain any single
   enemy ever suffered was 0.98 s at wave 1, 0.98 at wave 2 and 1.32 at wave 3 - there is no stun
   lock at any wave. The delay is arrivals: a man is interrupted, the next arrives before he
   recovers. Do not "fix" a stun chain that does not exist. */
const G = require('../src/game.js');
const FM = G.FM || G;

const SEEDS = Number(process.argv[2] || 8);
const SECONDS = 5;

function trace(seed) {
  const E = new FM.Engine({ seed, bot: true });
  E.start(); E.state = 'play';
  const chain = new Map();
  let hurtFrames = 0, frames = 0, swing = null, longest = 0;
  for (let i = 0; i < 60 * SECONDS; i++) {
    E.step(1 / 60);
    if (E.state === 'upgrade') E.chooseUpgrade(0);
    frames++;
    for (const e of E.enemies) {
      if (e.dead) { chain.delete(e); continue; }
      const c = chain.get(e) || { n: 0, best: 0 };
      if (e.state === 'hurt') { hurtFrames++; c.n++; if (c.n > c.best) c.best = c.n; } else c.n = 0;
      chain.set(e, c);
      if (c.best > longest) longest = c.best;
    }
    if (swing === null) for (const e of E.enemies) if (!e.dead && e.state === 'wind' && e.atk) { swing = E.time; break; }
    if (swing !== null) break;
  }
  return { seed, swing, hurtFrames, frames, longest: longest / 60 };
}

const f = v => v === null ? ' never' : v.toFixed(2);
console.log('seed   swing  hurtFrames/frames  longest chain');
for (let s = 1; s <= SEEDS; s++) {
  const r = trace(s * 17);
  console.log(String(r.seed).padStart(4), f(r.swing).padStart(7),
    (r.hurtFrames + '/' + r.frames).padStart(15), (r.longest.toFixed(2) + ' s').padStart(15));
}
console.log('\nA late swing with many hurt frames is the player winning the opening, not an empty street.');
console.log('A long single chain would be a stun lock; on r132 the worst was 0.98 s at waves 1 and 2.');
