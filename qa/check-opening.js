/* The first thirty seconds, as numbers.

   "Dead air" is the thing that makes a beat 'em up feel like a cutscene: the player stands on an
   empty street with nothing to hit. Measured on the live r84 build with the bot, every wave ended
   with 1.45 s of nothing (1.1 s clear phase + the next wave's 0.35 s first spawn) and 10.8% of the
   first 30 s had no live enemy at all. This check holds the opening to a curve and fails when the
   pacing regresses.

   The pressure bound is the FIRST BLOW LAUNCHED at the player, not the first blow that lands.
   Measured on r131, the first landing had drifted to 11.33 s on one seed - not because the street
   was quiet but because the competent bot parries everything with the 0.24 window. That is evidence
   the bot is good, not that the player faces no pressure, so the gate now watches the swing.
   firstHit is still printed, ungated, so a real change in how hard the opening lands still shows.

   node check-opening.js             exit 0 = the opening lands inside every bound, and the old
                                              numbers (control, run automatically) land outside them
        node check-opening.js --noswing     a street where nobody swings must go red
        node check-opening.js --burst       a street where everyone swings at once must go red */
const G = require('../src/game.js');
const FM = G.FM || G;

const SEEDS = [17, 34, 51, 68];
const NOSWING = process.argv.includes('--noswing');
const BURST = process.argv.includes('--burst');
if (NOSWING) FM.NO_SWING = true;
if (BURST) FM.SWING_NOW = true;
const BOUNDS = {
  firstEnemy: 0.45,    // s: the street is never empty for longer than this at the start
  firstPunch: 1.30,    // s: the bot is swinging before the player could get bored
  firstSwingMin: 0.50, // s: no blow before the wave is on screen (the first man is there at 0.35)
  firstSwingMax: 5.00, // s: and the first blow is launched at them inside five seconds
  firstKO: 6.50,       // s: a first kill inside the first exchange
  // the share barely moves when the gap shortens, because shorter gaps mean the bot clears more
  // waves inside the same 30 s (3 -> 4 here): the same 0.70 s, paid more often. So the enforced
  // number is the gap itself, and the share is a ceiling that only catches the old 1.45 s back.
  // measured on the current build the share runs 6.8-10.4% across seeds, and 13.8-14.4% with the old
  // pacing: 12 sits between the two spreads with room on both sides instead of on top of one of them
  emptyShare: 12.0,    // %: share of the first 30 s with no live enemy (r84: 11.6-14.4%)
  maxGap: 0.80         // s: worst single stretch of dead street (r84: 1.45 s)
};

function run(seed, old) {
  const E = new FM.Engine({ seed: seed, bot: true });
  if (old) { E.clearDelay = 1.1; E.spawnLead = 0.35; }
  E.start(); E.state = 'play';
  let firstEnemy = null, firstPunch = null, firstHit = null, firstKO = null, firstSwing = null;
  const origHit = E.hitPlayer.bind(E);
  E.hitPlayer = function () { if (firstHit === null) firstHit = E.time; return origHit.apply(E, arguments); };
  let empty = 0, frames = 0, open = 0, startT = 0, maxGap = 0;
  for (let i = 0; i < 60 * 30; i++) {
    E.step(1 / 60);
    if (E.state === 'upgrade') E.chooseUpgrade(0);
    frames++;
    const live = E.enemies.filter(e => !e.dead).length;
    if (live > 0) {
      if (firstEnemy === null) firstEnemy = E.time;
      if (open) { open = 0; maxGap = Math.max(maxGap, E.time - startT); }
    } else {
      empty++;
      if (!open) { open = 1; startT = E.time; }
    }
    if (firstSwing === null) {
      // 'wind' is set at the moment a man commits to a blow, before anything can land
      for (const e of E.enemies) if (!e.dead && e.state === 'wind' && e.atk) { firstSwing = E.time; break; }
    }
    if (firstPunch === null && (E.player.state === 'attack' || E.player.state === 'heavy')) firstPunch = E.time;
    if (firstKO === null && E.stats.kills > 0) firstKO = E.time;
  }
  if (open) maxGap = Math.max(maxGap, E.time - startT);
  return { seed, firstEnemy, firstPunch, firstSwing, firstHit, firstKO, emptyShare: 100 * empty / frames, maxGap, wave: E.wave, kills: E.stats.kills };
}

function fail(r) {
  const bad = [];
  if (!(r.firstEnemy <= BOUNDS.firstEnemy)) bad.push('firstEnemy ' + (r.firstEnemy && r.firstEnemy.toFixed(2)));
  if (!(r.firstPunch <= BOUNDS.firstPunch)) bad.push('firstPunch ' + (r.firstPunch && r.firstPunch.toFixed(2)));
  if (!(r.firstSwing !== null && r.firstSwing >= BOUNDS.firstSwingMin && r.firstSwing <= BOUNDS.firstSwingMax))
    bad.push('firstSwing ' + (r.firstSwing === null ? 'never' : r.firstSwing.toFixed(2)));
  if (!(r.firstKO <= BOUNDS.firstKO)) bad.push('firstKO ' + (r.firstKO && r.firstKO.toFixed(2)));
  if (!(r.emptyShare <= BOUNDS.emptyShare)) bad.push('empty ' + r.emptyShare.toFixed(1) + '%');
  if (!(r.maxGap <= BOUNDS.maxGap)) bad.push('maxGap ' + r.maxGap.toFixed(2));
  return bad;
}

const f = n => n === null ? '  --' : n.toFixed(2);
let bad = 0;
console.log('seed  enemy  punch  swing   hit    KO   empty%  maxGap  wave kills');
for (const s of SEEDS) {
  const r = run(s, false);
  const b = fail(r);
  bad += b.length;
  console.log([String(s).padStart(4), f(r.firstEnemy).padStart(6), f(r.firstPunch).padStart(6), f(r.firstSwing).padStart(6), f(r.firstHit).padStart(6),
    f(r.firstKO).padStart(5), r.emptyShare.toFixed(1).padStart(6), r.maxGap.toFixed(2).padStart(7),
    String(r.wave).padStart(5), String(r.kills).padStart(5)].join(' ') + (b.length ? '   FAIL: ' + b.join(', ') : ''));
}

// control: the numbers r84 shipped with. If this passes, the check is not measuring the fix.
const ctl = SEEDS.map(s => run(s, true));
const ctlBad = ctl.reduce((n, r) => n + fail(r).length, 0);
console.log('control (old 1.1 s clear / 0.35 s lead): empty ' +
  (ctl.reduce((a, r) => a + r.emptyShare, 0) / ctl.length).toFixed(1) + '%, maxGap ' +
  ctl.reduce((a, r) => Math.max(a, r.maxGap), 0).toFixed(2) + ' s, ' + ctlBad + ' bounds broken');

if (NOSWING || BURST) {
  // these arms exist to prove the gate can go red; passing means the gate is blind
  const label = NOSWING ? '--noswing (no man ever swings)' : '--burst (every man swings at once)';
  const swings = SEEDS.map(s => run(s, false).firstSwing);
  console.log(label + ': first swing ' + swings.map(v => v === null ? 'never' : v.toFixed(2)).join(', '));
  if (bad === 0) { console.log('CONTROL DID NOT FAIL: the gate cannot see ' + label); process.exit(1); }
  console.log('CONTROL OK (' + bad + ' bound(s) broken under ' + label + ')');
  process.exit(0);
}
if (bad) { console.log('FAIL: ' + bad + ' bound(s) broken'); process.exit(1); }
if (ctlBad === 0) { console.log('FAIL: the control passed too - the check does not see the pacing'); process.exit(1); }
console.log('OK: opening inside every bound, and the old pacing fails it');
