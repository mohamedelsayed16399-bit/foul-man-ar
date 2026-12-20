# qa — the checks behind every "all green" in the notes

Every script here runs against the game in this repo and **exits non-zero when it fails**. A check
that prints FAIL and exits 0 is not a check.

Most of them take a positive control (`--control`, `--flat`, `--nocharge`, `--nomarker`, `--leak`…):
the same test with the fix removed, which must then fail. A check that cannot be made to fail proves
nothing, so the controls are part of the suite, not an extra.

## Layout

    check-*.js     engine and rendering checks, node, no browser needed
    check-*.py     checks that need a headless Chrome (pixels, fonts, audio, timing)
    check-build.py the tree still builds the file being served (no browser, no node)
    check-gates.py no two gates check the same ground (no browser, no node)
    ladder.js      four simulated players on forty seeds: the balance table
    general-measure.js   the wave-8 boss, measured (arrival, hits, win rate)
    boss-measure.js      the wave-6 boss, measured the same way
    shoot.py, backdrop.py, fighter_ab.py, baketime.py   the still-frame harnesses used for the
                                                         before/after images in the notes

## Running everything

    bash qa/run-all.sh

It stops at the first failure and exits non-zero. The browser checks need `google-chrome` on PATH.

## What they need

`check-*.js` read `../game.js` and `../render.js`; the `check-*.py` ones read `../dist/index.html`,
so run `python3 build.py` first if you changed a source file.
