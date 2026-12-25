#!/usr/bin/env python3
"""src/ is the game; index.html is what GitHub Pages serves. This gate says they are the same build.

Why it exists (r143): both stalls the r142 audit reported were real on the tree and absent from the
shipped file. src/game.js was eight rounds behind index.html - it still had flat chip and no walk-in
timeout - and every qa/check-*.js reads src/, so the checks were measuring a game nobody could play.
The live page was fine and the repo said otherwise. Two defects were reported against code that had
already been fixed, and the same drift would have shipped a rebuild that undid eight rounds.

It builds from src/ with src/build.py itself (one build implementation, not a copy of it) and
compares the result with the shipped index.html, ignoring only the build stamp. The control changes
one character in a copy of src/game.js and must then see a difference.

Run: python3 qa/check-build.py            exit 0 = src/ rebuilds the shipped file
     python3 qa/check-build.py --drift    control: one character off, must fail
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src')
LIVE = os.path.join(ROOT, 'index.html')
STAMP = re.compile(r"const BUILD = '[^']*';")


def normalise(path):
    with open(path, encoding='utf-8') as f:
        return STAMP.sub("const BUILD = 'X';", f.read())


def build(srcdir, out):
    """Build with src/build.py, the same script the publish uses."""
    r = subprocess.run([sys.executable, os.path.join(srcdir, 'build.py'), '--round', 'r0', '--out', out],
                       cwd=srcdir, capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit('BUILD FAILED: ' + (r.stderr or r.stdout).strip())


def main():
    drift = '--drift' in sys.argv[1:]
    if not os.path.exists(LIVE):
        print('BUILD FAIL: no index.html at the repo root')
        return 1
    with tempfile.TemporaryDirectory() as td:
        sd = os.path.join(td, 'src')
        shutil.copytree(SRC, sd)
        if drift:
            p = os.path.join(sd, 'game.js')
            with open(p, encoding='utf-8') as f:
                s = f.read()
            s2 = s.replace('DMG_MUL = 1.14', 'DMG_MUL = 1.15', 1)
            if s2 == s:
                print('CONTROL BROKEN: the drift it introduces is not in src/game.js any more')
                return 1
            with open(p, 'w', encoding='utf-8') as f:
                f.write(s2)
        out = os.path.join(td, 'built.html')
        build(sd, out)
        built, live = normalise(out), normalise(LIVE)

    same = built == live
    if drift:
        if same:
            print('CONTROL DID NOT FAIL: one character off in src/game.js and the build still matched')
            return 1
        print('CONTROL OK (one character off in src/game.js and the build no longer matches)')
        return 0
    if same:
        print('BUILD OK (src/ rebuilds the shipped index.html, stamp aside, %d chars)' % len(built))
        return 0

    # say where they part, on the first line that differs, so the next person does not have to hunt
    a, b = built.splitlines(), live.splitlines()
    for i in range(max(len(a), len(b))):
        x = a[i] if i < len(a) else '<end of build>'
        y = b[i] if i < len(b) else '<end of shipped file>'
        if x != y:
            print('BUILD FAIL: src/ and the shipped index.html are different files at line %d' % (i + 1))
            print('  build:  ' + x[:160])
            print('  shipped:' + y[:160])
            break
    print('  (rebuild and publish, or the next upload ships a build that is not this source)')
    return 1


if __name__ == '__main__':
    sys.exit(main())
