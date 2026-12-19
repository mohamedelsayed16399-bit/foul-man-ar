#!/usr/bin/env bash
# Run every check in this folder. Stops at the first failure and exits non-zero.
# A check that prints FAIL and exits 0 would slip through here, which is why each one is also
# read by hand for an exit code - see the note in README.md.
set -u
cd "$(dirname "$0")/.." || exit 1
fail=0
for f in qa/check-*.js; do
  if node "$f" >/dev/null 2>&1; then echo "PASS $f"; else echo "FAIL $f"; fail=1; fi
done
for f in qa/check-*.py; do
  if python3 "$f" >/dev/null 2>&1; then echo "PASS $f"; else echo "FAIL $f"; fail=1; fi
done
echo "--- controls (each of these must FAIL, and the script says so itself) ---"
for f in qa/check-audit.py qa/check-blur.py qa/check-hash.py qa/check-mix.py qa/check-offline.py \
         qa/check-perf.py qa/check-sound.py qa/check-stage.py qa/check-variant.py; do
  if python3 "$f" --control >/dev/null 2>&1; then echo "CONTROL-OK $f"; else echo "CONTROL-BROKEN $f"; fail=1; fi
done
for pair in "qa/check-endless.js --flat" "qa/check-general.js --nocharge" "qa/check-hero.js --nomarker" "qa/check-haptic.js --nobuzz" "qa/check-shield.js --noshield" "qa/check-weapon.js --noweapon" "qa/check-hints.js --nohint" "qa/check-layout.js --tight"; do
  set -- $pair
  if node "$1" "$2" >/dev/null 2>&1; then echo "CONTROL-OK $pair"; else echo "CONTROL-BROKEN $pair"; fail=1; fi
done
exit $fail
