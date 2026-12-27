#!/bin/sh
# Runs every suite side by side. Uses Node if present, otherwise the JavaScript engine built into macOS.
cd "$(dirname "$0")/.." || exit 1
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
run() { if command -v node >/dev/null 2>&1; then node tests/tests.js "$1"; else "$JSC" tests/tests.js -- "$1"; fi; }
out=$(mktemp -d); pids=""; fail=0
for s in unit courses courses2 stress ablation; do run $s >"$out/$s" 2>&1 & pids="$pids $!"; done
for p in $pids; do wait "$p" || fail=1; done
for s in unit courses courses2 stress ablation; do echo "== $s"; cat "$out/$s"; done
rm -r "$out"
[ $fail = 0 ] && echo "ALL PASSED" || echo "FAILURES ABOVE"
exit $fail
