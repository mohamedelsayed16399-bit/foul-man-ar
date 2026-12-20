/* A wave has to end: either the street is cleared or the player is beaten. It must never be
   possible to stand in a fight that can do neither.

   qa/hunt-stall.js builds the states that could cause that (two men walking in to the same mark,
   a player on low health holding block) and proves each one resolves. This file is the other half:
   it plays the modes for real, for minutes, and watches every wave's clock.

   Two arms, because the two shapes are different:
     arm 1  the lagged bot plays endless for 20 minutes on each of three seeds. A wave that neither
            clears nor kills him is a hang. He restarts after a loss, so the 20 minutes are many
            runs, not one - he dies around wave 6, and the deep-wave shape is hunt-stall's job.
     arm 2  a player who holds guard and never attacks, for 5 minutes. He can never clear a wave, so
            every wave must end with his death. This is the shape that hung on r140: a floor put on
            hp under a guarded blow made a player on low health immortal for as long as he held the
            button, and a wave ran 1094 s. Chip is priced by how long the guard has been up now, so
            a held guard bleeds out and the wave ends.

   Run: node check-stall.js           exit 0 = every wave ended inside 120 s
        node check-stall.js --legacy  control: flat chip and no walk-in timeout, must fail */
const G = require('../src/game.js');
const FM = G.FM || G;
const LEGACY = process.argv.includes('--legacy');
if (LEGACY) { FM.LEGACY_ENTER = true; FM.LEGACY_CHIP = true; }

const CAP = 120;            // seconds of game time a single wave may run
const ARM1_MIN = 20, ARM1_SEEDS = 3;
const ARM2_MIN = 5, ARM2_SEEDS = 3;

function soak(minutes, seeds, drive) {
  const out = { waves: 0, deaths: 0, worst: 0, worstWave: 0, stalls: [] };
  for (let s = 0; s < seeds; s++) {
    let E = new FM.Engine({ seed: 7001 + s * 37, bot: drive.bot });
    E.endless = true; E.start(); E.state = 'play';
    let waveStart = E.time, w = E.wave, frames = 0, elapsed = 0;
    const goal = minutes * 60;
    while (elapsed < goal) {
      drive.act(E, frames);
      E.step(1 / 60);
      frames++;
      elapsed = E.time;
      if (E.state === 'gameover') {
        out.deaths++;
        E = new FM.Engine({ seed: 9000 + s * 101 + out.deaths, bot: drive.bot });
        E.endless = true; E.start(); E.state = 'play';
        waveStart = E.time; w = E.wave; continue;
      }
      if (E.wave !== w) {
        const d = E.time - waveStart;
        out.waves++;
        if (d > out.worst) { out.worst = d; out.worstWave = w; }
        waveStart = E.time; w = E.wave;
      }
      const d = E.time - waveStart;
      if (d > CAP) {
        const live = E.enemies.filter(e => !e.dead);
        out.stalls.push('seed ' + (7001 + s * 37) + ' wave ' + w + ' ran ' + d.toFixed(1) + ' s; hp ' +
          Math.round(E.player.hp) + '; ' + live.map(e => e.type + '@' + Math.round(e.x) + ' ' + e.state).join(' '));
        break;
      }
      if (frames > 60 * 60 * 90) break;   // a run that will not move is not a measurement
    }
  }
  return out;
}

// arm 1: the bot plays. Its own skill is the only thing steering.
const a1 = soak(ARM1_MIN, ARM1_SEEDS, { bot: true, act() {} });
// arm 2: hold guard, never attack, never walk.
const a2 = soak(ARM2_MIN, ARM2_SEEDS, {
  bot: false,
  act(E) { E.input.x = 0; E.input.z = 0; E.input.punch = false; E.input.heavy = false; E.input.block = true; }
});

console.log('arm 1 bot, endless ' + ARM1_MIN + ' min x ' + ARM1_SEEDS + ': ' + a1.waves + ' waves, ' +
  a1.deaths + ' losses, worst wave ' + a1.worst.toFixed(1) + ' s (wave ' + a1.worstWave + ')');
console.log('arm 2 guard held, endless ' + ARM2_MIN + ' min x ' + ARM2_SEEDS + ': ' + a2.deaths +
  ' losses, worst wave ' + a2.worst.toFixed(1) + ' s (wave ' + a2.worstWave + ')');

const stalls = a1.stalls.concat(a2.stalls);
if (LEGACY) {
  if (!stalls.length) { console.log('CONTROL DID NOT FAIL: the soak cannot see a frozen wave'); process.exit(1); }
  console.log('CONTROL OK (' + stalls.length + ' wave(s) never end with flat chip and the old walk-in)');
  for (const s of stalls.slice(0, 4)) console.log('  ' + s);
  process.exit(0);
}
if (stalls.length) {
  console.log('STALL FAIL (' + stalls.length + ' wave(s) passed ' + CAP + ' s)');
  for (const s of stalls) console.log('  ' + s);
  process.exit(1);
}
if (!a1.waves || !a2.deaths) { console.log('SOAK DID NOT RUN: nothing was measured'); process.exit(1); }
console.log('STALL OK (no wave passed ' + CAP + ' s in either arm)');
