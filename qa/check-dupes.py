#!/usr/bin/env python3
"""Fail loudly if two top-level function declarations share a name.

The later copy silently wins in JS, so an edit to the earlier one does nothing.
Run this before every build:  python3 check-dupes.py
"""
import re, sys, pathlib

FILES = ['game.js', 'render.js', 'boot.js', 'sim.js']
pat = re.compile(r'^\s*(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s*[:=]\s*function\b|^\s*function\s+([A-Za-z_$][\w$]*)\s*\(|^\s*([A-Za-z_$][\w$]*)\.prototype\.([\w$]+)\s*=\s*function')
found = {}
for f in FILES:
    p = pathlib.Path(f)
    if not p.exists():
        continue
    for i, line in enumerate(p.read_text(encoding='utf-8').splitlines(), 1):
        m = pat.match(line)
        if m:
            name = m.group(1) or m.group(2) or (m.group(3) + '.' + m.group(4))
            found.setdefault(name, []).append(f'{f}:{i}')

dupes = {k: v for k, v in found.items() if len(v) > 1}
for k, v in sorted(dupes.items()):
    print(f'DUPLICATE {k}: ' + ', '.join(v))
print(f'duplicate function declarations: {len(dupes)}')
sys.exit(1 if dupes else 0)
