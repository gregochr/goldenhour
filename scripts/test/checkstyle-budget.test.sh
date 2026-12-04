#!/bin/bash
# Tests for scripts/quality/checkstyle_budget.py (docs/engineering/code-quality-plan.md, section 2.2).
#
# The budget is the only thing stopping backend complexity debt from growing, so a check that passes when a count
# rose, or a `write` that raises the sum, defeats the gate. Fixture Checkstyle XML and budget files are written
# here and fed through `python3 -I`, exactly as CI runs it.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

BUDGET_PY="$SCRIPTS/quality/checkstyle_budget.py"

# run_script MODE RESULT BUDGET: combined output in OUT, exit code in RC
run_script() {
    OUT="$(python3 -I "$BUDGET_PY" "$1" --result "$2" --budget "$3" 2>&1)"
    RC=$?
}

# Two findings for Foo (one check twice), one for Bar. The runner's absolute prefix differs from a laptop's.
cat > "$WORK/result.xml" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<checkstyle version="9.3">
<file name="/home/runner/work/goldenhour/goldenhour/backend/src/main/java/com/x/Foo.java">
<error line="10" severity="warning" message="too long" source="com.puppycrawl.tools.checkstyle.checks.sizes.MethodLengthCheck"/>
<error line="40" severity="warning" message="too long" source="com.puppycrawl.tools.checkstyle.checks.sizes.MethodLengthCheck"/>
<error line="40" severity="warning" message="complex" source="com.puppycrawl.tools.checkstyle.checks.metrics.CyclomaticComplexityCheck"/>
</file>
<file name="C:\Users\me\goldenhour\backend\src\main\java\com\x\Bar.java">
<error line="1" severity="warning" message="file" source="com.puppycrawl.tools.checkstyle.checks.sizes.FileLengthCheck"/>
</file>
<file name="/home/runner/work/goldenhour/goldenhour/backend/src/main/java/com/x/Clean.java">
</file>
</checkstyle>
EOF

write_budget() {
    printf '%s\n' "$2" > "$WORK/$1"
}

# ── equal passes, and keys are normalised ────────────────────────────────────────────────────────────────────
write_budget equal.json '{"com/x/Foo.java": {"MethodLength": 2, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"FileLength": 1}}'
run_script check "$WORK/result.xml" "$WORK/equal.json"
echo "-- equal budget"
assert_eq "exits 0" "0" "$RC"
assert_contains "prints both sums" "$OUT" "result=4 budget=4"
assert_not_contains "names no offender" "$OUT" "Over budget"

# ── a count over budget fails and names the pair ─────────────────────────────────────────────────────────────
write_budget over.json '{"com/x/Foo.java": {"MethodLength": 1, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"FileLength": 1}}'
run_script check "$WORK/result.xml" "$WORK/over.json"
echo "-- over budget"
assert_eq "exits 1" "1" "$RC"
assert_contains "names the pair with both counts" "$OUT" "com/x/Foo.java MethodLength: 2 (budget 1)"
assert_not_contains "does not name a pair that is fine" "$OUT" "Bar.java"

# ── a pair missing from the budget has budget 0 ──────────────────────────────────────────────────────────────
write_budget missing.json '{"com/x/Foo.java": {"MethodLength": 2, "CyclomaticComplexity": 1}}'
run_script check "$WORK/result.xml" "$WORK/missing.json"
echo "-- pair missing from the budget"
assert_eq "exits 1" "1" "$RC"
assert_contains "new debt in a new file is named" "$OUT" "com/x/Bar.java FileLength: 1 (budget 0)"

# ── a stale row (budget above the result) fails ──────────────────────────────────────────────────────────────
write_budget stale.json '{"com/x/Foo.java": {"MethodLength": 2, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"FileLength": 1}, "com/x/Gone.java": {"NPathComplexity": 3}}'
run_script check "$WORK/result.xml" "$WORK/stale.json"
echo "-- stale row"
assert_eq "exits 1" "1" "$RC"
assert_contains "names the stale pair" "$OUT" "com/x/Gone.java NPathComplexity: 0 (budget 3)"
assert_contains "explains the remedy" "$OUT" "Stale budget rows"

# ── no budget file is an empty budget ────────────────────────────────────────────────────────────────────────
run_script check "$WORK/result.xml" "$WORK/never-created.json"
echo "-- no budget file"
assert_eq "check fails loudly" "1" "$RC"
assert_contains "reports a zero budget" "$OUT" "result=4 budget=0"

# ── write lowers ─────────────────────────────────────────────────────────────────────────────────────────────
write_budget lower.json '{"com/x/Foo.java": {"MethodLength": 5, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"FileLength": 1}, "com/x/Gone.java": {"NPathComplexity": 3}}'
run_script write "$WORK/result.xml" "$WORK/lower.json"
echo "-- write lowers"
assert_eq "exits 0" "0" "$RC"
assert_file_has "keeps the current row" "$WORK/lower.json" '"MethodLength": 2'
assert_file_lacks "drops the stale file" "$WORK/lower.json" "Gone.java"
run_script check "$WORK/result.xml" "$WORK/lower.json"
assert_eq "check passes on the rewritten budget" "0" "$RC"
assert_eq "file ends with a newline" "0" "$(python3 -I -c "import sys; sys.exit(0 if open(sys.argv[1], 'rb').read().endswith(b'}\\n') else 1)" "$WORK/lower.json"; echo $?)"
assert_eq "keys are sorted" "com/x/Bar.java" "$(python3 -I -c "import json,sys; print(next(iter(json.load(open(sys.argv[1])))))" "$WORK/lower.json")"

# ── write at an equal sum re-homes rows (a pure move) ────────────────────────────────────────────────────────
write_budget moved.json '{"com/x/Old.java": {"MethodLength": 2, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"FileLength": 1}}'
run_script write "$WORK/result.xml" "$WORK/moved.json"
echo "-- write re-homes at an equal sum"
assert_eq "exits 0" "0" "$RC"
assert_file_has "row now lives under the new file" "$WORK/moved.json" "com/x/Foo.java"
assert_file_lacks "old file is gone" "$WORK/moved.json" "Old.java"

# ── write refuses a raise ────────────────────────────────────────────────────────────────────────────────────
write_budget raise.json '{"com/x/Foo.java": {"MethodLength": 1}, "com/x/Bar.java": {"FileLength": 1}}'
cp "$WORK/raise.json" "$WORK/raise.before"
run_script write "$WORK/result.xml" "$WORK/raise.json"
echo "-- write refuses a raise"
assert_eq "exits 1" "1" "$RC"
assert_contains "prints both sums" "$OUT" "new sum 4 exceeds the current budget's 2"
assert_eq "leaves the budget untouched" "$(cat "$WORK/raise.before")" "$(cat "$WORK/raise.json")"

# ── write creates a missing budget ───────────────────────────────────────────────────────────────────────────
run_script write "$WORK/result.xml" "$WORK/created.json"
echo "-- write creates a missing budget"
assert_eq "exits 0" "0" "$RC"
assert_file_has "has the rows" "$WORK/created.json" '"FileLength": 1'

# ── malformed budgets and unreadable inputs are rejected, not summed ─────────────────────────────────────────
echo "-- malformed budgets"
write_budget float.json '{"com/x/Foo.java": {"MethodLength": 3.0}}'
run_script check "$WORK/result.xml" "$WORK/float.json"
assert_eq "float count exits 2" "2" "$RC"
write_budget bool.json '{"com/x/Foo.java": {"MethodLength": true}}'
run_script check "$WORK/result.xml" "$WORK/bool.json"
assert_eq "bool count exits 2" "2" "$RC"
write_budget string.json '{"com/x/Foo.java": {"MethodLength": "3"}}'
run_script check "$WORK/result.xml" "$WORK/string.json"
assert_eq "string count exits 2" "2" "$RC"
write_budget list.json '[1, 2]'
run_script check "$WORK/result.xml" "$WORK/list.json"
assert_eq "non-object budget exits 2" "2" "$RC"
write_budget bad.json '{not json'
run_script check "$WORK/result.xml" "$WORK/bad.json"
assert_eq "invalid JSON exits 2" "2" "$RC"
assert_contains "one line" "$OUT" "cannot read the budget"
assert_not_contains "no traceback" "$OUT" "Traceback"
run_script check "$WORK/missing-result.xml" "$WORK/equal.json"
assert_eq "missing result exits 2" "2" "$RC"
run_script check "$WORK/result.xml" "$WORK"
assert_eq "a directory as the budget exits 2" "2" "$RC"

# ── the committed budget is well-formed ──────────────────────────────────────────────────────────────────────
echo "-- the committed budget"
python3 -I -c "import json,sys; d=json.load(open(sys.argv[1])); assert all(isinstance(n,int) and n>0 for c in d.values() for n in c.values())" \
    "$SCRIPTS/../backend/checkstyle-metrics-budget.json"
assert_eq "holds positive integers only" "0" "$?"

finish_tests
