# foul-man — notes for whoever works on this next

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

## Build

`python3 build.py` writes `dist/index.html`: one file, no network, no accounts, no tokens.
Publish it as `index.html` on `main`; GitHub Pages serves it at
https://mohamedelsayed16399-bit.github.io/foul-man-ar/

Verify a publish by fetching the live page and comparing bytes with `dist/index.html`, then read
`window.BUILD` — the same stamp is printed in the footer.
