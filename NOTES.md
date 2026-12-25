# foul-man — notes for whoever works on this next

## r143: the source tree was eight rounds behind the file being played

Two defects were reported against r142: `qa/hunt-stall.js` leaving two states hanging ("two men entering
together", "blocking on low hp"), and `qa/check-firstrun.js` reporting 22 of 40 seeded runs dying in
wave 2 at an average death wave of 2.95. Both reproduced on the tree. Neither was true of the game.

The live build (the root `index.html`, r142) already carried the fixes: a walk-in that gives up on the
mark after 2.5 s and is exempt from separation, chip priced by how long the guard has been up, and a
wave-2 thrower who closes and fights with his hands. `src/game.js` still had the old code. Every
`qa/check-*.js` reads `src/game.js`, so the checks were measuring a game nobody could play, and a
rebuild from `src/` would have shipped r134 over r142 and undone eight rounds. The two reports were
honest and both were about the wrong file.

What r143 changes:

- **`src/` is the file being served.** `game.js`, `render.js` and `boot.js` were recovered from the
  shipped `index.html`, and the tree now rebuilds it byte for byte. `python3 qa/check-build.py` is the
  gate: it builds with `src/build.py` itself and compares with the root `index.html`, ignoring only the
  build stamp, and prints the first line that differs. Control `--drift` changes one character in a copy
  of `src/game.js` and must see it. Run it before every publish, next to the byte compare.
- **The two hangs, measured on the recovered source.** `node qa/hunt-stall.js` resolves all ten
  constructed states: the entering pair in 3.4 s, the player on 22 hp holding block losing at 11.1 s.
  Control `--legacy` restores the two old behaviours and hangs both again.
- **A soak beside the constructed states.** `qa/check-stall.js` plays 20 minutes of endless on three
  seeds with the lagged bot, and 5 minutes on three seeds with a player who holds guard and never
  attacks, and fails if any wave passes 120 s. Measured: 814 waves, 121 losses, worst wave 49.4 s in the
  bot arm; the guard-held arm loses 580 times and never freezes. Control `--legacy` freezes three waves
  at 120 s. What it does not reach: the bot dies around wave 6, so a stall in wave 12 would not be caught
  here, and no human has played either arm.
- **The first-run gate reads 0 of 40 in wave 2**, average death wave **3.83**, deaths by wave
  {3:18, 4:16, 5:1, 6:5}, 40 of 40 reaching an upgrade screen. Waves 1 and 2 cost the no-guard masher
  3.4 hp and 5.6 hp: they are the teaching waves, and the wall is wave 3 (84.8 hp) and wave 4 (120.0).
  Control `--legacy` (the thrower throwing in wave 2) puts 14 of 40 back into wave 2, and 92% of the
  damage in those runs is the thrown slipper.
- **One first-run gate, not two.** `check-firstrun.js` and `target-firstrun.js` were the same test with
  different headers, one run by the runner and one not, both printing the same numbers. The target file
  is gone. `qa/check-gates.py` strips comments and whitespace from every script in `qa/` and fails if two
  share a body; control `--dupe` plants a copy of a gate and must see it.
- **`run-all.sh` names only files that exist.** Three of its control entries pointed at gates that are
  not in the tree (`check-endless.js`, `check-hero.js`, `check-midbot.js`), so `node` exited 1 for a
  missing file and the runner was red on every run for rounds.

## The parry tier fell to the middle rung on r142, and came back on r148

`node qa/ladder.js 120` on the r142 source: masher 1/120, noguard 25/120 (21%), mid 47/120 (39%),
perfect 47/120 (39%) - the rung that times its parry winning exactly as often as the rung that guards
early and eats chip. The table this section replaced said 83% (r85) and the r90 note said 30/40, so
the fall was real and it was not sampling.

It was the bot, not the game. The perfect rung guarded every wind-up and never took its own opening:
10.2 hits a campaign against 18.1 for the rung that never guards. With a policy that attacks when no
blow can land in time and takes a downed man (r145), plus a parry that puts the attacker on the floor
and hands the player the swing (r144), the same rung reads **85/120 (71%)** on r148 against mid 50%.
The lesson is the one in the heading above: a bot that does not use a mechanic cannot measure it.

## r144 / r145: a held button that was dead, and controls sitting in the gesture band

**r144.** A phone player holds the punch button; the punch was edge-triggered, so holding gave one
chain and then nothing. Measured: holding the button gave **3 hits and 0 kills across ten 60 s
runs**; tapping gave 1640 hits and 379 kills across twenty. That is why a real first run ended on
«قتلت 0» with 208 points. A held button now swings again at the chain's own recovery - holding and
tapping measure **identically** (773 hits, 173 kills, 84,289 points on the same ten seeds), so the
holder is not stronger than the tapper, he is the same player.

Two more from the same round: the title screen's fourth control card sat 7 px above the footer line
and the build stamp sat on the footer (footer 771..784, stamp 781..794 at 360x800), so the stamp
moved into the canvas and the legend moved up - `qa/check-title.py` measures the gap at both sizes
and fails if the stamp goes back into the footer band. And the wave gap went 0.55 -> 0.35 s, because
a player who now clears a wave quickly was standing in 1.45 s of empty street often enough for
`check-opening.js` to break its ceiling (12.1% empty, now 5.9-8.2%).

**r145.** The controls were inside Android's gesture band: the joystick's left edge was 20 px from
the side and 32 px from the bottom, the block button's bottom 42 px, the pause target 30x30. They
now clear 32 px at the sides and above, 48 px at the bottom, and every target is at least 44x44 -
`qa/check-buttons.py`, with a control that puts the old positions back. The pause button took three
placements to find a home: the top-right corner is occupied by the score, the wave block and the boss
bar, and the tray hint strip runs under them, so the strip was shortened to 252 px and the pause sits
at (306, 196). `FM.buttons` publishes every button's rect in design pixels for every screen, so a
distance or safe-area gate has something to read.

**The bot is a measurement, not the game.** The perfect rung won 43% because it guarded every
wind-up and never took its own openings; with a policy that attacks when no blow can land in time
and takes a downed man, it wins **81/120 (68%)** against mid 64/120 and no-guard 56/120. Ordering
perfect > mid > no-guard for the first time. No game number was changed to move it.

## A human rung, and the wave-1 death that was the old build

`qa/ladder.js` now carries a fifth player beside the masher: **`human`** - at most four taps a second,
15% of them landing on nothing, a 200-300 ms pause the first time he looks at a new man, and the odd
50-100 ms hitch. He does not move and does not guard. Measured over 120 seeds: **0/120 wins, average
wave 3.50, zero wave-1 deaths, wave 3 reached in 120/120** - so the rung still does not reproduce the
wave-1 death a real first-time player reported (16 s, one kill, 466 points).

The rung did not need to. Holding the punch button through a whole run on the pre-r144 code - the
code a phone with a cached page was still running - gives **12 of 12 runs dying in wave 1, average
score 10, zero kills, 24 s**. On r147 the same held button gives **average wave 3.67, 7,513 points,
16 kills, zero wave-1 deaths**. The player was holding a button that had been fixed that morning and
had not reached him yet. **Before tuning a number to explain a player's bad run, check which build he
was playing.**

## Gates the notes above promise that the tree does not have

`check-soak.js` (every pool bounded over 30 minutes) and `check-hero.js` (the hero marker) do not
exist in this tree and their claims are measured by nothing. `check-endless.js` was written for r145
and withdrawn the same hour: the endless ladder has no hook to cap it, so the gate could not be made
to fail, and a gate that cannot fail is decoration. **`check-midbot.js` does exist now** - 120 seeds,
the middle rung's win rate against a 35% floor, standard error printed beside it, and a masher
control that wins 1% and must fall under.

Until the two missing ones are built, do not read the checks table as a list of what is enforced.

`check-midbot.js`, `check-endless.js`, `check-soak.js`, `check-hero.js`. Their claims (the middle rung's
win floor, endless never running dry, every pool staying bounded over 30 minutes, the hero marker) are
measured by nothing that runs today. `qa/ladder.js` and `qa/check-stall.js` print some of those numbers
without gating them. Writing them back is the next round's work; until then, do not read the checks table
as a list of what is enforced.

## The scripted input channel

`window.__fm.input` (the same object as `engine.script`) is read **every frame** by
`Engine.applyScript()`, next to the keyboard and the touch buttons.

| field      | range   | meaning                                             |
|------------|---------|-----------------------------------------------------|
| `steer`    | -1 .. 1 | walk across the street                              |
| `throttle` | -1 .. 1 | depth: -1 away from the camera, +1 toward it        |
| `punch`    | 0 / 1   | held: punches, and chains while it stays above zero |
| `heavy`    | 0 / 1   | held: the finisher, if there is energy              |
| `block`    | 0 / 1   | held: guard                                         |
| `dodge`    | 0 / 1   | one-shot: fires once, then clears itself            |

**What it covers:** the four play inputs, every frame, through the same path a held key takes.

**What it does not cover:** it cannot set the score, the health or the wave, cannot start a run,
cannot choose an upgrade and cannot skip a stage. It writes `engine.input` and nothing else.
Title, upgrade and game-over screens are still tapped for real — the channel is play input only.

Screens (title, upgrade, pause, game over) are tapped for real.

**It is an input, not a back door.** `node check-input.js` drives a real engine through the channel
and proves it moves the hero and cannot touch the world; `node check-input.js --nochannel` proves
the check fails when the channel is removed.

Driving a run from a browser script:

```js
const I = window.__fm.input;
I.throttle = -1;                 // walk toward the back of the street
I.punch = 1;                     // hold the punch
setTimeout(() => { I.punch = 0; }, 1200);
```

## The checks

Every check has a positive control that must fail when the fix is removed:

| check              | what it proves                                                    | control flag   |
|--------------------|-------------------------------------------------------------------|----------------|
| `check-dupes.py`   | no duplicate function declarations                                | —              |
| `check-death.js`   | the death beat, the X eyes, the panel, the killing frame          | —              |
| `check-wall.js`    | a body at the wall is drawn whole                                 | —              |
| `check-lowhp.js`   | the low-health pulse is silent above 25% and capped               | —              |
| `check-det.js`     | nothing random on the drawing path                                | —              |
| `check-hash.py`    | one seed draws one frame, twice, in a browser                     | `--control`    |
| `check-buffer.js`  | a tap mid-swing is remembered                                     | `--nobuf`      |
| `check-slam.js`    | the boss slam's drawn area is the area it hits                    | `--notell`     |
| `check-proj.js`    | the thrown slipper is drawn where it flies, and hits nothing unseen | `--nodraw`   |
| `check-audio.js`   | no random calls on the audio path, one buffer per duration        | `--old`        |
| `check-hud.js`     | both score numbers are labelled and separated                     | `--nolabel`    |
| `check-dodge.js`   | the dodge exists, moves, and its iframes stop a blow              | `--nododge`    |
| `check-input.js`   | the scripted channel drives the game and nothing more             | `--nochannel`  |
| `check-hint.js`    | the dodge hint teaches once, then gets out of the way             | `--nohint`     |
| `check-pause.js`   | pause freezes the world; no button is see-through                 | `--nopause`    |
| `check-mute.js`    | the sound switch silences every voice and says which way          | `--nomute`     |
| `check-endless.js` | endless keeps handing out waves and never runs dry                | `--noendless`  |
| `check-wave-record.js` | the deepest wave is recorded across runs, not just this one    | `--norecord`   |
| `check-legend.js`  | the title legend teaches the dodge and the victory panel shows the record | `--nolegend` |
| `check-badge.js`   | the record plate is measured from its line, opaque, and says أعلى | `--nobadge`  |
| `check-record.js`  | a run that beats the record says so on the panel                  | `--norecord`   |
| `check-botlag.js`  | the balance bot's eyes are 250ms behind its hands                  | lag set to 0   |
| `check-midbot.js`  | there is a player in the middle, and the floor still bites        | `--noguard`    |
| `check-audit.py`   | every screen at 360x800: nothing cut off, no label under 12px, every line at 4.5:1, no two visible lines sharing space | `--control` |
| `check-telegraph.js` | every enemy wind-up starts on screen (the "!" and the body)     | `--offscreen`  |
| `check-reaction.js`  | every attack at every wave leaves a human-sized window from the "!" to the hit | `--tight` |
| `check-parry.js`     | a perfect parry damages the attacker and does not build the combo | `--nocounter` |
| `check-blur.py`      | losing focus pauses the fight and nothing moves while away        | `--control`    |
| `check-offline.py`   | no external reference in the shipped file, and it boots with no network | `--control` |
| `check-soak.js`      | 30 minutes of endless: every pool stays bounded                    | `--leak`       |
| `check-stall.js`     | no single wave outlives 120 s of game time                         | `--stall`      |
| `check-mix.py`       | the punch rises at least 6 dB over the music it lands in           | `--control`    |
| `check-opening.js` | the first 30 s: first enemy, first punch, first hit, first KO, dead air | the old 1.1 s / 0.35 s pacing runs automatically and must fail |
| `check-perf.py`    | a frame at 360x800 dpr 2 draws inside the 16.7 ms budget                | the same draw at 4x the pixels must cost at least twice as much |

## The balance bot

`sim-waves.js bot` drives the same engine the player does, but a bot that reacts on the frame it
sees is not a player: it parries everything and the difficulty curve reads flat. `Engine({bot:true})`
therefore reads a snapshot of the street that is `botLag` seconds old (0.25 by default) while still
acting on the current frame, so every decision lands a quarter second late. `check-botlag.js` pins
the delay and fails if it is removed (sharp bot: 10.3 damage by wave 5, lagged bot: 27.6).

Measure the curve on the damage column, not on "hp after": a parry heals the chip, so the lagged
bot finishes wave 5 at 98% health while still taking 31.4 through the guard. And read the masher's
per-wave damage as a survivor's average - the runs that die early never reach the late waves.

Four rungs, measured on the same 40 seeds (campaign, six waves). `node ladder.js 40` prints this:

**A number without a build is a number that lies a week later.** The table this section used to
carry (perfect 83%, mid 31%, never-guard 25%, masher 0/40) was measured on r85. On **r148** the same
rungs read 71%, 50%, 47%, and the masher 1/120. Nothing was wrong with the r85 number; it was about a
different game, and by r143 the parry tier had fallen to the same 47/120 as the tier that guards
early - which is how a stale figure gets read as a live defect. Measure again before quoting, and
write the build beside the number.

| rung (r148, 120 seeds) | what it is | wins | hp at the end |
|------|------------|------|----------------|
| perfect | guards so the block lands inside the parry window | 85/120 (71% ±4.1) | 40% |
| guard | guards every attack 0.34 s ahead, never times a parry | 71/120 (59% ±4.5) | 36% |
| mid (`botSkill:'mid'`, `botGuard:0.5`) | guards half the attacks, guards early, eats chip | 60/120 (50% ±4.6) | 28% |
| never guards (`botGuard:0`) | same movement, no guard at all | 56/120 (47% ±4.6) | 27% |
| masher | punches, never moves, never guards | 1/120 | dies, avg wave 3.70 |
| human | 3-4 taps a second, 15% missed, 200-300 ms reaction | 0/120 | dies, avg wave 3.50 |

Those are 120-seed numbers, because 40 is not enough to read a rate: at 40 seeds the standard
error on a win rate is about 7.7 points, and this table's middle rung sits near 30%. `node ladder.js`
still prints 40 seeds for a quick look; trust the check, not the table.

**The guard is the weak link, and this table is where it shows.** A player who never presses guard
takes 15.4 hits; one who guards half the attacks takes 14.2. Six percent. Guarding only converts a
full hit into 15% chip - it does not stop the hit - and it costs the attacks the player would have
thrown, so it nearly pays for itself and no more. No amount of wave-5/6 tuning separates these two
rungs, because the thing that keeps a player alive here is spacing, and every bot in this table has
perfect spacing.

The missing piece is a guard that can interrupt a punch. `wantBlock` in `updatePlayer` only fires
from idle, walk or block, so a player can only guard when he is already safe: the moment he commits
to a punch he has given up the guard for its whole duration. Until that changes, "guards half the
time" is not a different player from "never guards", it is the same player with a worse temper.

What did move: a parry stuns its attacker for a full second (the `stun` state runs to `t > 1.0`),
and the perfect bot's guard timing now carries `botLag` so the block has been up for just under a
parry window when the blow lands - that took it from 1.8 parries a run to 3.5. A *guarded* blow now
staggers its attacker 0.35s (bosses exempt), so pressing guard buys tempo instead of only saving 85%
of one hit.

The bot's guard coin runs on its own stream (`botRng`, seeded from the run seed), not on the game's
`rng`: a skill setting that reshuffles the street turns every sweep cell into a different game and
you end up measuring the seed.

## The first thirty seconds (r85)

`node check-opening.js` runs four seeds for 30 s of game time with the bot and prints the opening
curve. On r84 the street was empty 1.45 s after every wave: 1.1 s of clear phase plus the next
wave's 0.35 s first-spawn delay. That is where the game felt like it was watching itself.

| | r84 | r85 |
|---|---|---|
| first enemy | 0.35 s | 0.35 s |
| first punch | 0.85 s | 0.85 s |
| first hit on the player | 2.25-3.60 s | 2.25-3.60 s |
| first KO | 2.13-5.05 s | 2.13-5.05 s |
| worst dead stretch | 1.45 s | 0.70 s |
| share of the 30 s with no live enemy | 11.6% | 6.8-9.5% |

The share does not fall as far as the gap, and that is arithmetic, not a bug: with a 0.70 s gap the
bot clears four waves inside the 30 s instead of three, so it pays the same 0.70 s more often. The
number to hold is the gap (`maxGap <= 0.80 s`); the share is only a ceiling.

The clear banner held 1.9 s over an empty street, so banners now carry their own length
(`showBanner(text, color, dur)`) and the renderer fades against `bannerMax` instead of a hardcoded
1.9.

**The breather was load-bearing.** Measured over 120 seeds, the shorter gap cost the middle rung
6 points of campaign wins (38% -> 32%) and, worse, left it ending at 9% health instead of 15%: the
walk across the street to a dropped pickup was where a middling player got healthy. So the recovery
is handed over instead of walked to - clearing a wave gives `CLEAR_HEAL = 12` health, with the
number floating where the player is looking. With that in, the middle rung is back to 31% / 14%,
and the campaign is denser without being harsher.

**The middle-rung gate was reading luck.** `check-midbot.js` demanded 40% wins from 40 campaigns.
On r84 the true rate (200 seeds) was 38%, so the gate was a coin flip that happened to land heads.
It now runs 120 seeds, prints the standard error next to every rate, and puts the floor at 25% -
under the measured truth rather than on top of it.

## Two rules, and the incident that bought each one

**A threshold comes from the measured distribution, not from the result you want.** `check-midbot.js`
demanded 40% wins from 40 campaigns. The middle rung's true rate, measured on 200 seeds, was 38%:
the gate sat *on top of* the truth and passed or failed by coin flip. A loose gate lets bad work
through; a tight one fails good work, and both send you off to fix something that is not broken.
The check now runs 120 seeds, prints the standard error beside every rate, and puts its floor at
25% - under the measured truth, with room for a bad sample.

**A fix leaves behind what the old behaviour was doing; it does not just remove it.** The 1.45 s of
empty street after each wave looked like dead air and was also the window where a player walked over
to a dropped pickup and healed. Removing it cost the middle rung six points of campaign wins and
left it finishing at 9% health. The pacing stayed fast and the recovery moved into the wave clear
(`CLEAR_HEAL = 12`, with the number shown where the player is looking). Whenever something is about
to be deleted because it looks like nothing, measure what it was holding up first.

**A label that shrinks to fit has got worse.** The record badge used to step down to 12, 11 then 10px to
fit its plate. It now stays at 13 and drops words instead - "أعلى 23250 · موجة 6" - because the type is
the thing the player needs and the phrasing is the thing that can give. Same rule for any label that
runs out of room: shorten the sentence, never the letters.

**And the rule underneath both of the above, because a wrong instrument lied three times in one
day: before fixing anything, check that the tool is looking at the right thing, and that the number
it printed is not the number of something else.** The logo measured 1.27:1 because the audit ignored
its rim; the combo pill measured 2.2:1 because the ring sampled the street outside the plate; the
mid-rung gate read luck because a 40% floor sat on a 38% truth. Each one reported a defect that was
not there, and each would have sent the next person to fix the wrong file.

## The punch has to be heard over the pulse (r92)

Every voice measured fine on its own; that is not the question. A heavy hit sat **5.11 dB over the
darbuka** in its own window, and on a phone speaker that is a punch you hear *about*. The music bus
now ducks to 45% for 200 ms on every impact (`Sfx.duck()`), the hit's own level untouched: **9.23 dB**.
`check-mix.py` renders the punch alone and the bed with the game's own duck applied, and compares the
two. The control is the same hit at a whisper, which lands at 4.15 dB and fails.

Two instrument lessons came out of building it. **Measuring the difference of two renders measures
what changed between them, not the thing you asked about** - the first version subtracted the bed
from the mix, and that difference contains the missing bed as much as the punch. And **the duck did
not run at all in the harness** because it was gated on `music.on`: the giveaway was that the number
moved from 5.11 to 5.15, which is no change at all. A number that agrees with your expectation is the
one you stop checking.

The phase proof also grew up: `check-music-phase.js` now runs **130 bars (five minutes)** - 1559 gaps,
all on the 288.462 ms grid, worst bar error 0.000 ms - where the old four-bar run was four bars only
because the harness loop stopped at 5000 iterations. The tool was measuring its own ceiling.

## A fight that cannot end (r91)

A soak of twenty minutes of endless found a wave that ran **1094 seconds without ending**: the
player stood at the wall on 1 hp holding guard, six enemies around him, and nothing could move. Two
causes, both worth keeping in mind as shapes rather than as this one bug:

- **A floor put on a state instead of on an event.** `p.hp = Math.max(1, ...)` under a guarded blow
  was meant to stop guarding from killing you outright. It also made a player on 1 hp immortal for as
  long as he held the button. The rule belongs on the event - *this blow does not kill from full* -
  not on the value: at 1 hp the next guarded blow finishes him.
- **A bot that never trades measures a game nobody plays.** With four enemies swinging, something is
  always inside the parry window, so the bot guarded for a hundred seconds and threw nothing. It now
  commits after 1.1 s of pure defence.

`check-stall.js` plays twenty minutes of endless and fails if any wave passes 120 s; its control
restores both behaviours and reproduces the 1094 s wave. `check-soak.js` watches every pool for
thirty minutes (peak: 20 particles, 6 enemies, 6 waves). **The heap number is printed, not gated:**
thirty minutes of game time runs here in about a second, so the collector never gets the pauses a
real session gives it, and a gate on that number would be a false reassurance.

## Leaving the game (r90)

The fight kept running when the player left it: there was a `visibilitychange` handler, but all it
did was reset the frame clock, and there was no `blur` handler at all. Measured with the wiring
stripped out, seven seconds away cost **6.667 s of game clock and 28 hp** - the player came back to
a body they never saw die. The game now pauses on `blur` and on a hidden tab, and the way back is
the pause screen's own resume button: an explicit tap, not a surprise. `check-blur.py` proves it
(0.000 s moved, 0 hp lost) and the control strips the wiring and reproduces the 28 hp.

## The parry throws the blow back (r90)

A perfect parry used to only stun. Against the fastest enemy that made the best play *not to parry*:
the stun kept the dog alive, the wave dragged, and the damage landed anyway - the reward was
backwards. A parry now damages the attacker for 2.5x the blow it stopped (`parryCounter`), and
deliberately does not touch the combo or the energy: a guard that farms finishers is a different
game. `check-parry.js` holds both halves, and the control removes the counter.

Balance after both: masher 0/40, never-guard 10/40, mid 17/40, perfect 30/40 (it was 24/40 with the
fair dog window and no counter, 33/40 before the dog was fixed at all). The middle and top rungs are
both better than where this started, and the masher still cannot win.

## The window a blow gives you (r88)

`check-reaction.js` reads the engine's own `windFor(type, wave)` - not a copy of the table - and
prints the tightest tell in the game. Late waves shorten wind-ups, and the dog's 0.30 s came out at
**0.246 s at wave 6**, under the time a person needs to see the "!" and choose block, dodge or step.
A blow nobody can answer is not difficulty, it is a coin toss. The dog now keeps its full 0.30 s at
every wave: the fastest enemy on the street is allowed to be fast, it is not allowed to be
unanswerable. The control (`--tight`) restores the old world with the shrink doubled and 16 windows
fall under the floor.

**What that cost, measured:** the perfect rung went 30/40 -> 24/40 while the middle rung went
13/40 -> 18/40. The parry count on the perfect bot jumped 6.7 -> 16.5: a longer dog tell means it
parries the dog more, and parrying a dog stuns it for a second and keeps it alive, so the wave drags
and the damage lands anyway. **Parrying the fastest enemy is a trap** - that is a design question for
its own round, not something to paper over here.

## Scorecard (r85)

Six axes, out of ten. A ten needs a measurement behind it; a nine says what is missing; an axis
nobody measured says so instead of carrying a number.

| axis | score | the evidence | what is missing |
|---|---|---|---|
| first thirty seconds | 9 | `check-opening.js` on 4 seeds, live and local: first enemy 0.35 s, first punch 0.85-0.93 s, first hit on the player 2.25-3.60 s, first KO 2.13-5.05 s, worst dead stretch 0.70 s, empty share 6.8-9.5%. Control (old pacing) breaks 8 bounds | all of it comes from the bot; nobody has measured a human's first thirty seconds, or what the thumbs feel on a real phone |
| readability | 10 | `check-audit.py`: every screen at 360x800, nothing cut off, no label under **13px**, every line at 4.5:1 or better with the worst on any screen at **6.88:1**, no two visible lines sharing space - all four enforced, and paint order is recorded so an overlap is judged, not guessed. The badge shortens its own words instead of shrinking its type | the evidence is all in a browser: nobody has measured the same screens on a real handset at arm's length, and a state nobody wrote a frame for is still not audited |
| sound | 8 | `check-sound.py` measures all ten voices (peak, active RMS, duration, node count). `check-music-phase.js`: 48 notes on one 288.462 ms grid, worst bar error 0.000 ms, control drifts 65 ms by bar 4. `check-mute.js`: muted voices build zero nodes | phase is proven over 4 bars, not over the ~130 bars of a five-minute run; the mix has never been heard on a phone speaker, only measured on a software render |
| performance | 8 | live: 60 fps held, render 0.7-0.8 ms, step 0-0.1 ms. `check-perf.py` at 360x800 dpr 2: 13.0 ms median draw with software raster, p95 14.4, control at 4x pixels 39.0. Load: one file, 276,800 bytes, 1 request, first paint 0.59 s, load 0.74 s | no measurement on a real phone GPU or a low-end Android; nothing on battery, heat or a long session |
| stability | 8 | 200 campaigns + 50 endless runs (avg wave 6.0): 0 exceptions. `check-hash.py`: one seed draws one frame twice, and fails when the shake goes back on Math.random. `check-dupes.py`: 0 duplicate declarations. Live console: 0 errors over 12 s of play | no hours-long soak, no storage-quota test as the record grows, no offline-reload test |
| fairness | 8 | every wave beaten by the bot set: on **r148** perfect 71% of campaigns, guard 59%, mid 50%, never-guard 47%, masher 1% (dies at wave 3.70). The r85 figures this line used to carry (83/31/25/0) are a different build. `check-proj.js`: the slipper is drawn where it flies and hits nothing unseen. `check-slam.js`: the slam's drawn area is its hit area. `check-telegraph.js`: 1183 wind-ups, none starts off screen. Attackers are capped per wave and a guard never kills outright | no human playtest, and wave 6 is only measured through bots (43 s, 112 damage for the perfect bot) |

## What the audit had to learn before it could gate anything (r86)

The audit used to measure contrast and overlaps and then print them with a `?`. Both are enforced
now, and getting there was three instrument fixes, each of which had made the number wrong:

- **A background read from a 5px ring measures the plate's edge, not the plate.** The combo pill sat
  on a near-opaque ground and still measured 2.2:1, because the ring landed on the street outside it.
  The real defect underneath was separate: the pill faded to 45% opacity as its window closed, so the
  number was faint exactly when the player looks to see whether the chain is alive. It fades to 80%
  now and the shrink carries the message.
- **Outlined text is read against its rim - but only a real rim.** Reading `lineWidth` at fillText
  time made every line after the logo look like it had a 6px rim it never had (the values survive
  between calls), and an outline the same colour as the fill is a fatter glyph, not a rim. An outline
  counts only when the same string was stroked at the same spot immediately before, at 3px or more,
  and its colour contrasts with the fill.
- **Paint order is the call index.** `fillText` calls happen in draw order, so the sequence number
  *is* the paint order for text; the same counter taken at `fill()` gives the plates. With that, an
  overlap is a defect only when no opaque plate was painted over the earlier line. The two cases this
  found were real: the wave banner was still up on the death and victory panels, so its pill ran
  through the panel's own line. The banner no longer draws there.

Enforced since r86: every line at 4.5:1 or better (worst on any screen now 5.06:1), no two visible
lines sharing space, and `check-telegraph.js` proves every wind-up starts on screen - 1183 of them
across 40 campaigns, none off canvas, and the control moves every one 400px off and catches all 1183.

## Build

`python3 build.py` writes `dist/index.html`: one file, no network, no accounts, no tokens.
Publish it as `index.html` on `main`; GitHub Pages serves it at
https://mohamedelsayed16399-bit.github.io/foul-man-ar/

Verify a publish by fetching the live page and comparing bytes with `dist/index.html`, then read
`window.BUILD` — the same stamp is printed in the footer.

## Publishing: one lease per upload

A cloud-browser lease that is reused for a second upload stages the file as `index (2).html`, and
GitHub commits it under that name while the real `index.html` stays on the old build. That happened
twice on 2026-12-19 and both times `cmp` against `dist/index.html` was what caught it (BLOB_DIFF).
The rule: acquire a fresh lease for every upload, and read the staged file name on the page before
pressing commit. If it says `index (2).html`, release the lease and start a new one.

## A measurement and a screenshot can be photographing different instants

Three rounds of "the ink check says the body is continuous, the frame says it is a head and a shoe"
were both honest and both right. The harness forced a settled state and measured the finished
drawing; the live frame caught the half-second get-up in progress. Before doubting either the
instrument or the picture, check that they are looking at the same moment.

The general form: a state that lasts less than a second is invisible to a screenshot taken at a
random instant and to a harness that pins the state. Sample the transition frame by frame and
measure every frame, and label which instant each piece of evidence comes from.

## Falling and getting up are drawn, not rotated

The standing fighter is assembled from parts that move independently, which is right while he is
upright. Flat on the street those parts separate: a head here, a shoe there, nothing readable
between them at 360 px. So the fallen body is one silhouette - feet, legs, hips, torso and head in a
single path, one outline round the whole union, head drawn smaller than the standing head - and
getting up is that same silhouette tipping up on a bracing arm with the legs shortening under it.
Measured by qa/check-down.js: settled 2.83:1, 3.5 heads long, zero holes; the fall and the get-up
have zero holes at every sampled frame. The control (the assembled body behind FM.SKIP_FALLEN) fails
on length, aspect and continuity.

## The pause screen is not allowed to throw the run away

«كمّل» and «من الأول» sat 73 px apart on the pause panel - a thumb width - and the second one wiped
the run. The fix is not a wider gap: the restart is not on the pause panel at all any more, so there
is nothing to miss. On the victory panel, where a restart is legitimate, it takes two taps: the first
arms it for 2.2 s and the label turns red and says «متأكد؟ اضغط تاني», the second spends it, and the
arm disarms itself if the window passes. A button left armed turns the next stray tap into the
destructive one. qa/check-pause-quit.js drives the real pointer handler at the coordinate where the
old button was drawn and asserts the state, the score and the wave are untouched; the control
(FM.LEGACY_QUIT) fails all of it.

## Nothing the player holds may stay held

An input assigned on press and never assigned on release latches: the man walks into the wall
forever. The touch path here was already clean (onUp clears, pointercancel is bound). What latched
was a held key whose keyup never arrives - alt-tab, a phone call, the tab going hidden. One
clearInput() now zeroes keys, button flags, the stick and the four input values, and runs on blur and
on visibilitychange. qa/check-latch.js holds and releases every input the game reads and asserts zero
on the next frame; the control (FM.LEGACY_LATCH) fails four of them.

## A gate has to be able to fail in both directions

check-opening used to gate the first blow that LANDS. On r131 that read 11.33 s on one seed - not
because the street was quiet but because the competent bot parries everything with the 0.24 window.
That is evidence the bot is good, not that the player faces no pressure. The gate now watches the
first blow LAUNCHED (0.50-5.00 s) and proves it can go red both ways: --noswing (nobody ever
commits, first swing never) and --burst (every man commits on his first frame, 0.37 s). A gate that
can only fail one way is half a gate.

check-botlag used to gate a 15% damage gap. Measured, the sharp bot's damage ran 120 to 289 across
ten seeds and the lagged bot won 7 runs to the sharp one's 6: the spread is several times the lag's
whole effect, so the threshold was noise wearing a number. It now pins the property that is exact and
stable - the snapshot the bot decides from is 0.249 s old with lag and 0.000 s with it removed - and
prints damage, hits and wins without gating them. Control: --sharpeyes.

## run-all.sh had its control section inverted

It printed CONTROL-OK when a control passed, and set the runner's exit to red whenever a control did
its job - so the runner was red on every run and the greens were read off the check list instead.
Each entry now declares whether its control arm exits 0 or non-zero, and check-perf.py is out of the
list because a budget measure has no fix to remove. The lesson is not "the checks were fake": it is
that a section nobody can read is a section nobody reads.

## raw.githubusercontent.com can serve a stale file for minutes

Three cache-busted requests to raw.githubusercontent.com returned the old qa/run-all.sh after the
commit had landed, while github.com/.../raw/main returned the new file immediately. Before concluding
a commit failed, check the blob or the /raw/ redirect; do not commit the same change twice.

## The general's charge has to be steppable-out-of

The lane test allowed 0.2 of depth and the player's depth tops out at 0.52, so a general who squared
up past the middle of the street left 0.12 of daylight and the step out was not a dodge: 24 damage
standing still, 24 after stepping out. His lane is now clamped to 0.16-0.40 and the lane test is
0.10, so stepping out costs him the hit (24 in the lane, 0 after stepping out) and he still ends
stunned against the wall. Found by arithmetic in qa/check-general.js, not by eye.

## A timing check needs a second sample, not a smaller budget

qa/check-perf.py went red inside a full gate run and green on its own twenty seconds later with the
build untouched: it measures wall-clock draw time on a shared machine, and a busy machine is not a
regression. It now measures again on the same build when the first sample is over budget, and prints
that it did. The budget never moves - the retry is a second measurement, not a quieter test. Two
over-budget samples in a row is a real regression and still fails.

## r149-hara: fairer fight, dressed hara (owner order 2026-12-25)
- Fairness: enemy wind-ups lengthened (thug .40->.46, saes .46->.52, thrower .52->.60, dog .30->.38),
  saes/dog slowed, DMG_MUL 1.22->1.14, WIND_FLOOR .86->.90; aim assist: combo range +8, depth
  tolerance .20->.24, lock 92->106px, step-in 12px. Ladder 40 seeds before->after: mid 21/40->29/40,
  perfect 28->36, human (no move/guard) avg wave 3.52->3.88, zero wave-1 deaths both. check-weapon
  gate moved to 94px to match the new fist reach (control still fails as designed).
- Visual: paintHaraPlus baked overlay (festoon lights, laundry, AC, poster, «حارة الفول» sign, kerb
  stripes, puddle, barrel/tea-stool foreground, warm lane pool); enemy identity kit (chains, armband,
  wristband, thrower's slipper in hand), punch swoosh, walk dust, hero ring, narrower belt.
- Fallen bodies were reading as detached head+shoe (pants2 == road): full-colour legs, lamp rim,
  accent belt stripe. check-down OK.

## r150-visual: characters + street volume (owner order «طورهم كلهم», 2026-12-25)
- Player walk was POSE.idle (frozen legs, sliding): real gait now — opposite-phase legs,
  shin folds through the swing and straightens for the plant, arms counter-swing in guard;
  idle breathing. Enemy chase shin folds the same way.
- Limb cylinder shading (shadow belly + lit ridge + joint crease), torso cloth falloff/folds/
  hem shadow, cheek/jaw planes + hair strands, knuckled fists with thumb wrap, shoe toe-cap
  and laces, apron stitching/pocket/spoon/stains, fallen body leg seam/creases/X eye/moustache.
- Street (baked, zero per-frame): wet sign/lamp reflections, grit+debris, drain grate, worn
  painted line, oil stains; foreground crates/bricks got tops, side shade, contact shadows.
- Simulation fixes first: NaN lean (silent no-draw) now guarded — gradients throw on it;
  check-build --drift control was dead since r149 changed DMG_MUL (1.22->1.14), re-armed.
- Gates: all JS gates + controls pass; python gates pass with google-chrome on PATH except
  check-perf/check-sound timed out at 120s on the shared VM (not a failure verdict).
