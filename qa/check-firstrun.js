/* The first run has to survive long enough to teach something.

   The player's first run is the one where he is learning that punching works, and he will spend it
   tapping punch and walking at whatever is nearest, with no guard and no dodge.

   Measured on r133 with exactly that bot: 22 of 40 runs died in wave 2 and never saw a second
   upgrade screen. The wave ended with a thrower, a man who throws from outside the player's reach,
   which is the one thing a player who has not learned to guard cannot answer.

   Measured again on r142, same 40 seeds, with the wave-2 thrower closing and fighting with his
   hands: 0 of 40 die in wave 2, deaths by wave {3:18, 4:16, 5:1, 6:5}, average death wave 3.83,
   40 of 40 reach an upgrade screen. Waves 1 and 2 cost the masher 3.4 hp and 5.6 hp - they are the
   teaching waves - and the wall is wave 3 (84.8 hp) and wave 4 (120.0 hp). That is the shape the
   target asked for: the wall moved off the first minute, and a player who never guards still does
   not cruise through the campaign.

   What was measured trying to meet it, on r133, with the bot in this file:
     - removing the wave-2 thrower (4 thugs instead): 0 of 40 died in wave 2, average death wave
       4.15 - and the fight stalled instead: the stall check went red with a wave that ran 331 s.
     - 3 thugs in wave 2: no wave-2 deaths, average 4.03, and the stall check passes at 109.3 s
       against a 120 s cap - three seconds of margin is not a fix, it is a coin flip.
     - nerfing the thrower's numbers for wave 2 (damage x0.5, throw damage x0.4, tell x1.6):
       byte-identical results, 22 of 40 still died in wave 2. His danger is his behaviour - he
       stands outside the player's reach - not his damage, so numbers cannot reach it.
   What shipped (r137): in wave 2 he does not throw at all and his reach is a fist's, not a throw's
   (ranged off, throwCd parked, range 230 -> 36). A speed increase was tried with it and stalled a
   wave at 305 s; speed was the trigger, reach was not, so reach is what shipped.

   ONE FILE (r143). This check used to exist twice: here and in qa/target-firstrun.js, with the same
   bot, the same 40 seeds and the same thresholds, differing only in the header - one a gate the
   runner ran, the other a target it did not, both printing the same numbers. The target file is
   gone, and qa/check-gates.py fails if a second copy of any gate appears under another name.

   Asserts, over 40 seeds with the no-guard bot:
     - every run reaches the upgrade screen at least once;
     - no run dies in wave 2;
     - the average death wave is between 3 and 6: the wall is wave 3 or later, and a player who never
       guards still does not cruise past the campaign.

   Control (--legacy, FM.LEGACY_WAVE2) puts the thrower's slipper back in wave 2 and must fail:
   measured on r142 it gives 14 of 40 deaths in wave 2, 92% of that damage from the thrown slipper.

   Run: node check-firstrun.js            exit 0 = the first run reaches the first upgrade
        node check-firstrun.js --legacy   the r133 thrower, which must fail */
const G = require('../src/game.js');
const FM = G.FM || G;

const LEGACY = process.argv.includes('--legacy');
if (LEGACY) FM.LEGACY_WAVE2 = true;

const SEEDS = 40;

function run(seed) {
  const E = new FM.Engine({ seed });
  E.start(); E.state = 'play';
  let frames = 0, screens = 0;
  while (frames++ < 60 * 400) {
    if (E.state === 'upgrade') { screens++; E.chooseUpgrade(0); continue; }
    if (E.state === 'gameover') return { wave: E.wave, screens };
    const live = E.enemies.filter(e => !e.dead);
    const p = E.player;
    let tx = 0, tz = 0;
    if (live.length) {
      live.sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x));
      const e = live[0];
      tx = Math.abs(e.x - p.x) > 30 ? Math.sign(e.x - p.x) : 0;
      tz = Math.abs(e.z - p.z) > 0.06 ? Math.sign(e.z - p.z) : 0;
    }
    E.input.x = tx; E.input.z = tz;
    E.input.punch = true; E.input.heavy = false; E.input.block = false;
    // a masher TAPS: the attack fires on a fresh tap, not on a held button. Measured the other way
    // round once and got 0 kills in 23 seconds - a harness that holds the button measures nothing.
    if (frames % 7 === 0) E.input.tapPunch = true;
    E.step(1 / 60);
  }
  return { wave: E.wave, screens };
}

const rows = [];
for (let s = 1; s <= SEEDS; s++) rows.push(run(s * 7));
const byWave = {};
for (const r of rows) byWave[r.wave] = (byWave[r.wave] || 0) + 1;
const avg = rows.reduce((a, r) => a + r.wave, 0) / rows.length;
const noScreen = rows.filter(r => r.screens === 0).length;
const diedIn2 = rows.filter(r => r.wave === 2).length;

console.log('no-guard first run, ' + SEEDS + ' seeds: deaths by wave ' + JSON.stringify(byWave) +
  ', average ' + avg.toFixed(2) + ', reached an upgrade screen ' + (SEEDS - noScreen) + '/' + SEEDS);

const fails = [];
if (noScreen) fails.push(noScreen + ' run(s) never reached the upgrade screen');
if (diedIn2) fails.push(diedIn2 + ' run(s) died in wave 2');
if (!(avg >= 3 && avg <= 6)) fails.push('average death wave ' + avg.toFixed(2) + ' is outside 3 to 6');

if (LEGACY) {
  if (fails.length === 0) { console.log('CONTROL DID NOT FAIL: the check cannot see the thrower in wave 2'); process.exit(1); }
  console.log('CONTROL OK (' + fails.join('; ') + ')');
  process.exit(0);
}
if (fails.length) { console.log('FIRSTRUN FAIL'); for (const f of fails) console.log('  - ' + f); process.exit(1); }
console.log('FIRSTRUN OK (a player who only mashes reaches the upgrade screen and the wall is at wave 3 or later)');
