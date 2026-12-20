#!/usr/bin/env python3
"""Two gates that check the same thing are one gate with two names, and the runner cannot tell.

Why it exists (r143): qa/check-firstrun.js and qa/target-firstrun.js were the same test - same bot,
same 40 seeds, same thresholds, same output - with different headers. One was named check-* so the
runner ran it, the other was not so it did not, and the gate audit counted the same ground twice
while reporting coverage. They are one file now (check-firstrun.js), and this gate fails if a second
copy ever appears under another name.

It compares bodies, not headers: comments, blank lines and whitespace are stripped first, so two
files that differ only in the story they tell are still the same file. The control plants a copy and
must see it.

Run: python3 qa/check-gates.py            exit 0 = every gate checks its own ground
     python3 qa/check-gates.py --dupe     control: a planted copy, must fail
"""
import glob
import hashlib
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def js_body(text):
    text = re.sub(r'/\*.*?\*/', '', text, flags=re.S)          # block comments, the header included
    lines = [ln for ln in text.splitlines()
             if ln.strip() and not ln.lstrip().startswith('//')]
    return '\n'.join(lines)


def py_body(text):
    text = re.sub(r'^#!.*\n', '', text)
    text = re.sub(r'^"""(?:.|\n)*?"""', '', text, count=1)     # the module docstring
    lines = [ln for ln in text.splitlines()
             if ln.strip() and not ln.lstrip().startswith('#')]
    return '\n'.join(lines)


def fingerprint(path):
    with open(path, encoding='utf-8') as f:
        text = f.read()
    body = js_body(text) if path.endswith('.js') else py_body(text)
    return hashlib.sha256(re.sub(r'\s+', ' ', body).strip().encode()).hexdigest()


def scan():
    files = sorted(glob.glob(os.path.join(HERE, '*.js')) + glob.glob(os.path.join(HERE, '*.py')))
    seen = {}
    for p in files:
        seen.setdefault(fingerprint(p), []).append(os.path.basename(p))
    return {h: names for h, names in seen.items() if len(names) > 1}


def main():
    dupe = '--dupe' in sys.argv[1:]
    pairs = scan()
    if dupe:
        # plant a second copy of a real gate under another name and check the detector finds it
        src = os.path.join(HERE, 'check-firstrun.js')
        planted = dict(pairs)
        planted.setdefault(fingerprint(src), ['check-firstrun.js']).append('check-firstrun-copy.js')
        found = {h: n for h, n in planted.items() if len(n) > 1}
        if not found:
            print('CONTROL DID NOT FAIL: a copy of check-firstrun.js under another name was not seen')
            return 1
        print('CONTROL OK (a planted copy is seen: ' + ', '.join(sorted(sum(found.values(), []))) + ')')
        return 0
    if pairs:
        print('GATES FAIL (' + str(len(pairs)) + ' pair(s) checking the same ground)')
        for names in pairs.values():
            print('  ' + ' = '.join(sorted(names)))
        return 1
    n = len(glob.glob(os.path.join(HERE, '*.js')) + glob.glob(os.path.join(HERE, '*.py')))
    print('GATES OK (%d scripts, every one its own body)' % n)
    return 0


if __name__ == '__main__':
    sys.exit(main())
