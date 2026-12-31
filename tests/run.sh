#!/bin/sh
# Runs every suite side by side. Uses Node if present, otherwise the JavaScript engine built into macOS.
cd "$(dirname "$0")/.." || exit 1
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
SUITES="unit limits worst1 worst2 worst3 worst4 presets1 presets2 damage mountain learning filters filterRaces ensemble particle surprise courses courses2 stress delay lateRaces ablation noisy fast fastRandom noCamera noCameraMax1 noCameraMax2 windy max1 max2"
run() { if command -v node >/dev/null 2>&1; then node tests/tests.js "$1"; else "$JSC" tests/tests.js -- "$1"; fi; }
out=$(mktemp -d); pids=""; fail=0
n=0
for s in $SUITES; do
  run $s >"$out/$s" 2>&1 & pids="$pids $!"
  n=$((n + 1)); [ $n = 8 ] && { for p in $pids; do wait "$p" || fail=1; done; pids=""; n=0; } # eight at a time
done
for p in $pids; do wait "$p" || fail=1; done
# The macOS engine does not pass on exit codes, so read the results too.
for s in $SUITES; do grep -q "^PASS" "$out/$s" && ! grep -qE "^FAIL|rror:|xception" "$out/$s" || fail=1; done
for s in $SUITES; do echo "== $s"; cat "$out/$s"; done
rm -r "$out"
[ $fail = 0 ] && echo "ALL PASSED" || echo "FAILURES ABOVE"
exit $fail
