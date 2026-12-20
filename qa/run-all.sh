#!/usr/bin/env bash
# Run every check in this folder.
#
# Exit codes are not enough to tell the three outcomes apart, and this runner used to pretend they were:
#   a control that CAUGHT a defect      exits non-zero (or prints CONTROL OK and exits 0)
#   a control that is DEAD              exits 0 when it should have caught
#   a gate that never STARTED           also exits non-zero, with a traceback
# On a clean clone the last two looked identical, which is how a whole night of red was read as
# "controls broken" when in fact no gate had run at all.
#
# This runner now separates them by inspecting the output, and exits with a different code for each:
#   0  every gate ran and every control caught what it was armed to catch
#   1  at least one control is dead (it passed when it should have failed)
#   2  at least one gate did not run (crash, missing module, missing file) - NOT a passing gate
set -u
cd "$(dirname "$0")/.." || exit 1
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT

did_not_run() {  # $1 = output file
  grep -qE 'Traceback \(most recent call last\)|MODULE_NOT_FOUND|Cannot find module|No such file or directory|command not found|EACCES' "$1"
}

fail=0
didnot=0

run_gate() {  # $1 = file, rest = args
  case "$1" in
    *.py) python3 "$@" >"$TMP" 2>&1 ;;
    *)    node "$@" >"$TMP" 2>&1 ;;
  esac
  return $?
}

echo "--- gates (each must pass on its own) ---"
for f in qa/check-*.js qa/check-*.py; do
  [ -f "$f" ] || continue
  run_gate "$f"; got=$?
  if [ "$got" = 2 ] || did_not_run "$TMP"; then
    echo "DID-NOT-RUN $f (exit $got) — $(tail -1 "$TMP" | cut -c1-120)"; didnot=1
  elif [ "$got" = 0 ]; then echo "PASS $f"
  else echo "FAIL $f (exit $got) — $(tail -1 "$TMP" | cut -c1-120)"; fail=1
  fi
done

echo "--- controls (each of these must FAIL, and the script says so itself) ---"
# pair = "wanted_exit file flag"
while read -r want f flag; do
  [ -n "${f:-}" ] || continue
  run_gate "$f" "$flag"; got=$?
  if [ "$got" = 2 ] || did_not_run "$TMP"; then
    echo "CONTROL-DID-NOT-RUN $f $flag (exit $got) — the gate never started: $(tail -1 "$TMP" | cut -c1-110)"; didnot=1
  elif { [ "$want" = 0 ] && [ "$got" = 0 ]; } || { [ "$want" = 1 ] && [ "$got" != 0 ]; }; then
    echo "CONTROL-OK $f $flag"
  else
    echo "CONTROL-DEAD $f $flag (exit $got, wanted $want) — it passed when it should have failed"; fail=1
  fi
done <<'PAIRS'
0 qa/check-general.js --nocharge
1 qa/check-haptic.js --nobuzz
1 qa/check-shield.js --noshield
1 qa/check-weapon.js --noweapon
1 qa/check-hints.js --nohint
1 qa/check-layout.js --tight
1 qa/check-pause-quit.js --legacy
1 qa/check-latch.js --legacy
0 qa/check-opening.js --noswing
0 qa/check-opening.js --burst
1 qa/check-botlag.js --sharpeyes
0 qa/check-secondhint.js --nohint
0 qa/check-proj.js --nodraw
1 qa/check-layout.js --moved
1 qa/check-proj.js --moved
0 qa/check-firstrun.js --legacy
1 qa/hunt-stall.js --legacy
0 qa/check-stall.js --legacy
0 qa/check-build.py --drift
0 qa/check-gates.py --dupe
0 qa/check-audit.py --control
0 qa/check-blur.py --control
0 qa/check-hash.py --control
0 qa/check-mix.py --control
0 qa/check-offline.py --control
0 qa/check-sound.py --control
0 qa/check-stage.py --control
0 qa/check-variant.py --control
0 qa/check-mute.js --nomute
PAIRS

if [ "$didnot" != 0 ]; then echo "RESULT GATES-DID-NOT-RUN"; exit 2; fi
if [ "$fail" != 0 ]; then echo "RESULT CONTROL-DEAD"; exit 1; fi
echo "RESULT OK"
exit 0
