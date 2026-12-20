/* The middle player has to be able to win sometimes, and the floor has to sit under the truth.

   NOTES promised this gate for rounds and the tree never had it, so "the game did not get harder"
   was enforced by nothing. It is the rung that matters: the perfect player is a ceiling and the
   masher is a floor, but the middle is where most people actually play.

   Measured on r145 over 240 seeds: mid 118/240 = 49% (standard error 3.2 points), noguard 112/240 =
   47%, perfect 105/240 = 44% before the bot policy fix and 68% after. The floor is 35%: under the
   measured rate with room for a bad sample, the way NOTES says a threshold has to be set - not on
   top of the number you want.

   Run: node check-midbot.js          exit 0 = the middle rung still wins
        node check-midbot.js --masher  control: a player who taps punch and never moves, guards or
                                       dodges wins about 1%, and must fall under the floor */
const G = require('../src/game.js');
const FM = G.FM || G;
const SEEDS = 120, DT = 1 / 60, FLOOR = 0.35;
const MASHER = process.argv.includes('--masher');

function campaign(opts) {
  let wins = 0;
  for (let s = 1; s <= SEEDS; s++) {
    const g = new FM.Engine(Object.assign({ seed: s * 13, bot: true }, opts));
    g.start(); g.state = 'play';
    let k = 0;
    while (k++ < 60 * 400) {
      g.step(DT);
      if (g.state === 'upgrade') g.chooseUpgrade(0);
      if (g.state === 'gameover' || g.state === 'victory') break;
    }
    if (g.state === 'victory') wins++;
  }
  return wins;
}

function masher() {
  let wins = 0;
  for (let s = 1; s <= SEEDS; s++) {
    const g = new FM.Engine({ seed: s * 13, bot: false });
    g.start(); g.state = 'play';
    let k = 0, tap = 0;
    while (k++ < 60 * 400) {
      tap += DT; if (tap >= 0.35) { tap = 0; g.pressStart(); }
      g.step(DT);
      if (g.state === 'upgrade') g.chooseUpgrade(0);
      if (g.state === 'gameover' || g.state === 'victory') break;
    }
    if (g.state === 'victory') wins++;
  }
  return wins;
}
const wins = MASHER ? masher() : campaign({ botSkill: 'mid', botGuard: 0.5 });
const rate = wins / SEEDS;
const se = Math.sqrt(rate * (1 - rate) / SEEDS);
console.log((MASHER ? 'masher' : 'mid') + ' rung: ' + wins + '/' + SEEDS + ' campaigns won (' +
  (100 * rate).toFixed(0) + '%, standard error ' + (100 * se).toFixed(1) + ' points, floor ' + (100 * FLOOR) + '%)');
if (MASHER) {
  if (rate >= FLOOR) { console.log('CONTROL DID NOT FAIL: the masher still clears the floor'); process.exit(1); }
  console.log('CONTROL OK (the masher wins ' + (100 * rate).toFixed(0) + '%, under the floor)');
  process.exit(0);
}
if (rate < FLOOR) { console.log('MIDBOT FAIL (the middle player wins ' + (100 * rate).toFixed(0) + '%, under the floor)'); process.exit(1); }
console.log('MIDBOT OK (a player who guards half the time still wins)');
