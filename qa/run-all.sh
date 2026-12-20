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
         qa/check-sound.py qa/check-stage.py qa/check-variant.py; do
  if python3 "$f" --control >/dev/null 2>&1; then echo "CONTROL-OK $f"; else echo "CONTROL-BROKEN $f"; fail=1; fi
done
# Two conventions live in this folder and the runner has to know which is which, or it mislabels a
# working control as broken and a blind one as fine:
#   exit 0  the check reports "CONTROL OK" itself - its inner assertions failed as they must
#   exit !0 the control arm exits non-zero on purpose, the way check-pause-quit.js --legacy does
# Entries below say which they are. check-perf.py has no control arm at all: it measures a budget,
# it does not assert a fix, so it is not in this list.
# r143: three entries pointed at files that are not in the tree (check-endless.js, check-hero.js,
# check-midbot.js). node exited 1 for a missing file, the runner read that as a broken control, and
# run-all.sh had been red on every run for rounds. A runner that names a gate nobody can run is the
# same defect as a gate that cannot fail: the list now only names what exists, and the gates the
# notes promise but the tree does not have are written down in NOTES.md instead.
for pair in "0 qa/check-general.js --nocharge" \
            "1 qa/check-haptic.js --nobuzz" "1 qa/check-shield.js --noshield" "1 qa/check-weapon.js --noweapon" \
            "1 qa/check-hints.js --nohint" "1 qa/check-layout.js --tight" \
            "1 qa/check-pause-quit.js --legacy" "1 qa/check-latch.js --legacy" \
            "0 qa/check-opening.js --noswing" "0 qa/check-opening.js --burst" \
            "1 qa/check-botlag.js --sharpeyes" "0 qa/check-secondhint.js --nohint" "0 qa/check-proj.js --nodraw" "1 qa/check-layout.js --moved" "1 qa/check-proj.js --moved" "0 qa/check-firstrun.js --legacy" "1 qa/hunt-stall.js --legacy" "0 qa/check-stall.js --legacy" "0 qa/check-build.py --drift" "0 qa/check-gates.py --dupe"; do
  want=${pair%% *}
  set -- ${pair#* }
  case "$1" in
    *.py) python3 "$1" "$2" >/dev/null 2>&1 ;;
    *)    node "$1" "$2" >/dev/null 2>&1 ;;
  esac
  got=$?
  if { [ "$want" = 0 ] && [ "$got" = 0 ]; } || { [ "$want" = 1 ] && [ "$got" != 0 ]; }; then
    echo "CONTROL-OK $1 $2"
  else
    echo "CONTROL-BROKEN $1 $2 (exit $got, wanted $want)"; fail=1
  fi
done
exit $fail
