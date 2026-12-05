#!/bin/bash
# Tests for scripts/quality/ratchet_sum.py (docs/engineering/code-quality-plan.md, section 2.3).
#
# The sum ratchet is what stops a re-baselined budget or suppressions file from raising the total, so a comparison
# that passes a higher head, or chokes on one of the two file shapes, defeats it. Fixtures are written here and fed
# through `python3 -I`, exactly as CI runs it.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

RATCHET_PY="$SCRIPTS/quality/ratchet_sum.py"

# ratchet BASE HEAD: combined output in OUT, exit code in RC
ratchet() {
    OUT="$(python3 -I "$RATCHET_PY" --base "$1" --head "$2" 2>&1)"
    RC=$?
}

put() {
    printf '%s\n' "$2" > "$WORK/$1"
}

# ── the budget shape: {file: {check: n}} ─────────────────────────────────────────────────────────────────────
put budget-base.json '{"a.java": {"FileLength": 1, "MethodLength": 2}, "b.java": {"NPathComplexity": 3}}'
put budget-equal.json '{"b.java": {"NPathComplexity": 3}, "c.java": {"FileLength": 3}}'
put budget-lower.json '{"a.java": {"FileLength": 1}}'
put budget-higher.json '{"a.java": {"FileLength": 1, "MethodLength": 2}, "b.java": {"NPathComplexity": 4}}'

echo "-- budget shape"
ratchet "$WORK/budget-base.json" "$WORK/budget-equal.json"
assert_eq "equal sum passes (rows moved)" "0" "$RC"
assert_contains "prints both sums" "$OUT" "base=6 head=6"
ratchet "$WORK/budget-base.json" "$WORK/budget-lower.json"
assert_eq "lower sum passes" "0" "$RC"
assert_contains "prints the lower head" "$OUT" "base=6 head=1"
ratchet "$WORK/budget-base.json" "$WORK/budget-higher.json"
assert_eq "higher sum fails" "1" "$RC"
assert_contains "prints the higher head" "$OUT" "base=6 head=7"

# ── the ESLint suppressions shape: {file: {rule: {"count": n}}} ──────────────────────────────────────────────
put eslint-base.json '{"src/A.jsx": {"complexity": {"count": 2}, "max-lines": {"count": 1}}, "src/B.js": {"max-params": {"count": 4}}}'
put eslint-equal.json '{"src/C.js": {"complexity": {"count": 7}}}'
put eslint-lower.json '{"src/A.jsx": {"complexity": {"count": 1}}}'
put eslint-higher.json '{"src/A.jsx": {"complexity": {"count": 3}, "max-lines": {"count": 1}}, "src/B.js": {"max-params": {"count": 4}}}'

echo "-- ESLint suppressions shape"
ratchet "$WORK/eslint-base.json" "$WORK/eslint-equal.json"
assert_eq "equal sum passes" "0" "$RC"
assert_contains "prints both sums" "$OUT" "base=7 head=7"
ratchet "$WORK/eslint-base.json" "$WORK/eslint-lower.json"
assert_eq "lower sum passes" "0" "$RC"
ratchet "$WORK/eslint-base.json" "$WORK/eslint-higher.json"
assert_eq "higher sum fails" "1" "$RC"
assert_contains "prints the higher head" "$OUT" "base=7 head=8"

# ── a missing or empty base is the first PR ──────────────────────────────────────────────────────────────────
echo "-- missing base"
ratchet "$WORK/never-created.json" "$WORK/budget-base.json"
assert_eq "missing base passes" "0" "$RC"
assert_contains "says so" "$OUT" "no base file"
: > "$WORK/empty.json"
ratchet "$WORK/empty.json" "$WORK/budget-base.json"
assert_eq "empty base passes" "0" "$RC"

# ── a missing head is an error, not a pass ───────────────────────────────────────────────────────────────────
echo "-- missing head"
ratchet "$WORK/budget-base.json" "$WORK/never-created.json"
assert_eq "missing head fails" "1" "$RC"

# ── non-integer counts are rejected, not summed as zero ──────────────────────────────────────────────────────
echo "-- malformed files"
put float.json '{"a.java": {"FileLength": 3.0}}'
ratchet "$WORK/budget-base.json" "$WORK/float.json"
assert_eq "float count exits 2" "2" "$RC"
put bool.json '{"a.java": {"FileLength": true}}'
ratchet "$WORK/budget-base.json" "$WORK/bool.json"
assert_eq "bool count exits 2" "2" "$RC"
put string.json '{"a.java": {"FileLength": "3"}}'
ratchet "$WORK/budget-base.json" "$WORK/string.json"
assert_eq "string count exits 2" "2" "$RC"
put eslint-float.json '{"src/A.js": {"complexity": {"count": 1.5}}}'
ratchet "$WORK/budget-base.json" "$WORK/eslint-float.json"
assert_eq "float suppression count exits 2" "2" "$RC"
put list.json '[1, 2]'
ratchet "$WORK/budget-base.json" "$WORK/list.json"
assert_eq "top-level list exits 2" "2" "$RC"
ratchet "$WORK/float.json" "$WORK/budget-base.json"
assert_eq "a malformed base exits 2" "2" "$RC"
put bad.json '{not json'
ratchet "$WORK/budget-base.json" "$WORK/bad.json"
assert_eq "invalid JSON exits 2" "2" "$RC"
assert_not_contains "no traceback" "$OUT" "Traceback"

finish_tests
