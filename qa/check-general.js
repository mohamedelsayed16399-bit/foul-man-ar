/* The second boss: a fight the player has to read, not out-damage.

   He has one move that matters - he telegraphs, then runs the width of the street. Stand in his lane
   and you take it; step out of the lane and he hits the wall and is stuck there for a beat, which is
   the window to hit him. This proves three things about the live engine:
     1. he is in endless wave 8, and in none of the six campaign waves (the balance there is untouched)
     2. the charge actually crosses the street and ends with him stunned against the wall
     3. the charge is dodgeable: the same charge that hits a player standing in the lane misses one
        who is not, and the wall stun happens either way

   node check-general.js            exit 0 = all three hold
   node check-general.js --nocharge positive control: his charge never fires, and this must fail
*/
const G = require('../src/game.js');
const FM = G.FM || G;
const DT = 1 / 60;
const NOCHARGE = process.argv.includes('--nocharge');

const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };

/* 1. where he shows up */
function lineup(wave, endless) {
  const g = new FM.Engine({ seed: 7, bot: false });
  g.start(); g.state = 'play';
  g.endless = !!endless;
  g.wave = wave - 1;
  g.nextWave();
  return g.waveQueue.map(q => q.type);
}
const campaign = [];
for (let w = 1; w <= 6; w++) campaign.push(lineup(w, false).join(','));
const inCampaign = campaign.some(l => l.indexOf('general') >= 0);
const e7 = lineup(7, true), e8 = lineup(8, true), e16 = lineup(16, true);
console.log('campaign 1-6: ' + campaign.join(' / '));
console.log('endless 7: ' + e7.join(','));
console.log('endless 8: ' + e8.join(','));
console.log('endless 16: ' + e16.join(','));
ok(!inCampaign, 'the second boss must not walk into the six campaign waves: the ladder there is a promise');
ok(e7.indexOf('general') < 0, 'wave 7 of endless must not be a boss wave');
ok(e8[0] === 'general', 'wave 8 of endless must open with the second boss');
ok(e16[0] === 'general', 'wave 16 of endless must open with him again');

/* 2 and 3. the charge: does it cross the street, does it end in a stun, can it be dodged */
function chargeRun(playerZ, dodge) {
  const g = new FM.Engine({ seed: 3, bot: false });
  g.start(); g.state = 'play';
  g.endless = true;
  g.enemies.length = 0;
  g.waveQueue.length = 0;                      // the wave's own men would shove him out of the run-up
  const e = FM.makeEnemy('general', 8, () => 0.5);
  e.x = 200; e.z = 0.4; e.state = 'chase'; e.t = 0; e.face = -1;
  if (NOCHARGE) e.chargeCd = 1e9;              // the control: the move never fires
  g.enemies.push(e);
  g.player.x = 90; g.player.z = playerZ; g.player.hp = 999; g.player.maxHp = 999;
  // only the charge counts: he still throws a normal punch when he is close, and counting that
  // would say "the charge landed" about a blow that never touched the player
  let chargeDmg = 0;
  const origHitPlayer = g.hitPlayer.bind(g);
  g.hitPlayer = function (d, x, o) {
    if (o && o.source === e && e.state === 'charge') chargeDmg += d;
    return origHitPlayer(d, x, o);
  };
  let charged = false, stunAfterCharge = false, x0 = null, travelled = 0, dodged = false;
  for (let i = 0; i < 60 * 12; i++) {
    // the dodge is a real input, not a state: step out of the lane from the moment the tell appears
    g.input.z = (dodge && (e.state === 'wind' || e.state === 'charge')) ? 1 : 0;
    if (dodge && e.state === 'wind' && e.atk && e.atk.spec.charge && !dodged) { dodged = true; g.player.z = playerZ; }
    const wasCharge = e.state === 'charge';
    if (wasCharge && x0 != null) travelled = Math.max(travelled, Math.abs(e.x - x0));
    g.step(DT);
    if (!wasCharge && e.state === 'charge') { charged = true; x0 = e.x; }
    if (wasCharge && e.state === 'stun') stunAfterCharge = true;
    if (g.state === 'gameover') break;
  }
  return { charged, stunAfterCharge, travelled, dmg: chargeDmg, x: e.x };
}
const inLane = chargeRun(0.4, false);   // standing still in his lane: the charge lands
const outOfLane = chargeRun(0.4, true); // the same lane, but stepping out when the tell appears
console.log('in the lane: charged ' + inLane.charged + ', travelled ' + inLane.travelled.toFixed(0) + 'px, ended stunned ' +
            inLane.stunAfterCharge + ', damage taken ' + inLane.dmg);
console.log('stepping out: charged ' + outOfLane.charged + ', travelled ' + outOfLane.travelled.toFixed(0) + 'px, ended stunned ' +
            outOfLane.stunAfterCharge + ', damage taken ' + outOfLane.dmg);

ok(inLane.charged, 'the general never charged');
ok(inLane.travelled > 50, 'the charge barely moved him (' + inLane.travelled.toFixed(0) + 'px)');
ok(Math.min(Math.abs(inLane.x - 96), Math.abs(inLane.x - 264)) < 26,
   'a charge that misses the player must end against the wall, and he stopped at x=' + inLane.x.toFixed(0));
ok(inLane.stunAfterCharge, 'a charge that hits the wall must leave him stunned, or there is no punish window');
ok(inLane.dmg > 0, 'a player standing in the lane took nothing from the charge');
ok(outOfLane.dmg === 0, 'a player who stepped out of the lane still got hit: the charge is not dodgeable');
ok(outOfLane.stunAfterCharge, 'a missed charge must still end against the wall, or the dodge buys nothing');

if (NOCHARGE) {
  if (fails.length === 0) {
    console.log('GENERAL CONTROL DID NOT FAIL: with the charge switched off the checks still passed');
    process.exit(1);
  }
  console.log('GENERAL CONTROL OK (' + fails.length + ' checks fail without the charge, as they must)');
  for (const f of fails) console.log('  - ' + f);
  process.exit(0);
}
if (fails.length) {
  console.log('GENERAL FAIL:');
  for (const f of fails) console.log('  - ' + f);
  process.exit(1);
}
console.log('GENERAL OK (endless 8 only, charge crosses the street, wall stun, dodgeable)');
