#!/bin/bash
# Tests for scripts/quality/checkstyle_budget.py (docs/engineering/code-quality-plan.md, section 2.2).
#
# The budget is the only thing stopping backend complexity debt from growing, so a check that passes when a count
# rose, or a `write` that raises the sum, defeats the gate. Fixture Checkstyle XML, Java sources, budget, sizes and
# exemptions files are written here and fed through `python3 -I`, exactly as CI runs it. The script finds its sources,
# exemptions and sizes beside itself, so each fixture tree holds a copy of it.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

FAKE="$WORK/repo"
SRC="$FAKE/backend/src/main/java/com/x"
EXEMPT="$FAKE/backend/checkstyle-metrics-exemptions.json"
SIZES="$FAKE/backend/checkstyle-metrics-sizes.json"
mkdir -p "$FAKE/scripts/quality" "$SRC"
cp "$SCRIPTS/quality/checkstyle_budget.py" "$FAKE/scripts/quality/"
BUDGET_PY="$FAKE/scripts/quality/checkstyle_budget.py"

# run_script MODE RESULT BUDGET: combined output in OUT, exit code in RC
run_script() {
    OUT="$(python3 -I "$BUDGET_PY" "$1" --result "$2" --budget "$3" 2>&1)"
    RC=$?
}

# finding LINE CHECK_PACKAGE_AND_NAME MESSAGE
finding() {
    printf '<error line="%s" severity="warning" message="%s" source="com.puppycrawl.tools.checkstyle.checks.%sCheck"/>\n' \
        "$1" "$3" "$2"
}
method_length() { finding 10 sizes.MethodLength "Method length is $1 lines (max allowed is 60)."; }
cyclomatic() { finding 40 metrics.CyclomaticComplexity "Cyclomatic Complexity is $1 (max allowed is 12)."; }
npath() { finding 40 metrics.NPathComplexity "NPath Complexity is $1 (max allowed is 200)."; }
params() { finding 7 sizes.ParameterNumber "More than 7 parameters (found $1)."; }
# xml_file PATH FINDING...
xml_file() {
    local name="$1"
    shift
    printf '<file name="%s">\n' "$name"
    printf '%s\n' "$@"
    printf '</file>\n'
}
# xml_report OUT FILE_ELEMENT...
xml_report() {
    local out="$1"
    shift
    { printf '<?xml version="1.0" encoding="UTF-8"?>\n<checkstyle version="9.3">\n'
      printf '%s\n' "$@"
      printf '</checkstyle>\n'; } > "$out"
}
FOO="/home/runner/work/goldenhour/goldenhour/backend/src/main/java/com/x/Foo.java"
BAR='C:\Users\me\goldenhour\backend\src\main\java\com\x\Bar.java'

# Two findings for Foo (one check twice), one for Bar. The runner's absolute prefix differs from a laptop's.
xml_report "$WORK/result.xml" \
    "$(xml_file "$FOO" "$(method_length 70)" "$(method_length 65)" "$(cyclomatic 13)")" \
    "$(xml_file "$BAR" "$(params 8)")" \
    "$(xml_file "/home/runner/work/goldenhour/goldenhour/backend/src/main/java/com/x/Clean.java")"

# The sizes recorded for result.xml, so the count tests below fail for the reason each names and no other.
record_sizes() {
    printf '%s\n' '{"com/x/Foo.java": {"MethodLength": [70, 65], "CyclomaticComplexity": [13]}, "com/x/Bar.java": {"ParameterNumber": [8]}}' > "$SIZES"
}
record_sizes

write_budget() {
    printf '%s\n' "$2" > "$WORK/$1"
}

# ── equal passes, and keys are normalised ────────────────────────────────────────────────────────────────────
write_budget equal.json '{"com/x/Foo.java": {"MethodLength": 2, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"ParameterNumber": 1}}'
run_script check "$WORK/result.xml" "$WORK/equal.json"
echo "-- equal budget"
assert_eq "exits 0" "0" "$RC"
assert_contains "prints both sums" "$OUT" "result=4 budget=4"
assert_not_contains "names no offender" "$OUT" "Over budget"

# ── a count over budget fails and names the pair ─────────────────────────────────────────────────────────────
write_budget over.json '{"com/x/Foo.java": {"MethodLength": 1, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"ParameterNumber": 1}}'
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
assert_contains "new debt in a new file is named" "$OUT" "com/x/Bar.java ParameterNumber: 1 (budget 0)"

# ── a stale row (budget above the result) fails ──────────────────────────────────────────────────────────────
write_budget stale.json '{"com/x/Foo.java": {"MethodLength": 2, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"ParameterNumber": 1}, "com/x/Gone.java": {"NPathComplexity": 3}}'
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
write_budget lower.json '{"com/x/Foo.java": {"MethodLength": 5, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"ParameterNumber": 1}, "com/x/Gone.java": {"NPathComplexity": 3}}'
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
write_budget moved.json '{"com/x/Old.java": {"MethodLength": 2, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"ParameterNumber": 1}}'
run_script write "$WORK/result.xml" "$WORK/moved.json"
echo "-- write re-homes at an equal sum"
assert_eq "exits 0" "0" "$RC"
assert_file_has "row now lives under the new file" "$WORK/moved.json" "com/x/Foo.java"
assert_file_lacks "old file is gone" "$WORK/moved.json" "Old.java"

# ── write refuses a raise ────────────────────────────────────────────────────────────────────────────────────
write_budget raise.json '{"com/x/Foo.java": {"MethodLength": 1}, "com/x/Bar.java": {"ParameterNumber": 1}}'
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
assert_file_has "has the rows" "$WORK/created.json" '"ParameterNumber": 1'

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

# ── code lines: comments and blank lines do not count, everything else does ──────────────────────────────────
# Sources are generated, so the exact count can be asserted: `write` records it in the sizes file.
# java_file NAME CODE_LINES: a class of exactly CODE_LINES code lines buried in comments and blank lines, with the
# literals that could be mistaken for comments.
java_file() {
    python3 -I - "$SRC/$1.java" "$2" <<'PY'
import sys
path, want = sys.argv[1], int(sys.argv[2])
q = '"' * 3
head = [
    '/**', ' * Javadoc.', ' */', '', '// a line comment', '/* block */', '/*', '  inside a block', '*/',
    'class T {',                                  # 1
    '    /** a member comment */',
    '    String a = "// not a comment";',         # 2
    '    String b = "/* not an opening";',        # 3
    '    char c = \'"\';  // a quote character',  # 4
    '    String d = "\\"/*";',                    # 5
    '    char e = \'/\';',                        # 6
    '    String t = ' + q,                        # 7
    '        // text, not a comment',             # 8
    '',
    '        /* also text',                       # 9
    '        \\' + q + ' still inside',           # 10
    '        ' + q + ';',                         # 11
    '    int f = 1; /* trailing comment opens',   # 12
    '       and closes */',
    '    /* leading */ int g = 2;',               # 13
]
body = ['    int x%d;' % i for i in range(want - 14)]
tail = ['    // the end', '}']                    # 14
open(path, 'w').write('\n'.join(head + body + ['', '    /* more', '     * comment', '     */'] + tail) + '\n')
PY
}
xml_report "$WORK/empty.xml"
clear_tree() { rm -f "$SRC"/*.java "$EXEMPT" "$SIZES" "$WORK/len.json"; }

echo "-- comment-only lines are not counted"
clear_tree
java_file Long 500
write_budget len.json '{}'
run_script check "$WORK/empty.xml" "$WORK/len.json"
assert_eq "500 code lines is not over the limit" "0" "$RC"
assert_contains "no finding" "$OUT" "result=0 budget=0"

echo "-- a new file over the limit"
java_file Long 501
run_script check "$WORK/empty.xml" "$WORK/len.json"
assert_eq "exits 1" "1" "$RC"
assert_contains "names it" "$OUT" "com/x/Long.java FileLength: 1 (budget 0)"
run_script write "$WORK/empty.xml" "$WORK/len.json"
assert_eq "write will not record it" "1" "$RC"
rm "$WORK/len.json"
run_script write "$WORK/empty.xml" "$WORK/len.json"
assert_file_has "the recorded size is the exact code-line count" "$SIZES" '501'

# ── a file or method already over a limit must not grow, although the count is unchanged ─────────────────────
echo "-- a long file has room to grow by a tenth, and no more (501 allows 551)"
java_file Long 551
run_script check "$WORK/empty.xml" "$WORK/len.json"
assert_eq "551 passes" "0" "$RC"
java_file Long 552
run_script check "$WORK/empty.xml" "$WORK/len.json"
assert_eq "552 fails" "1" "$RC"
assert_contains "names both sizes and the most allowed" "$OUT" "com/x/Long.java FileLength: 552 (recorded 501, may reach 551)"
run_script write "$WORK/empty.xml" "$WORK/len.json"
assert_eq "write refuses it" "1" "$RC"
assert_file_has "and leaves the record" "$SIZES" '501'

echo "-- write accepts growth inside the allowance and keeps the old record, however often it runs"
java_file Long 551
run_script write "$WORK/empty.xml" "$WORK/len.json"
assert_eq "exits 0" "0" "$RC"
assert_file_has "the record stays" "$SIZES" '501'
assert_file_lacks "the new value is not recorded" "$SIZES" '551'
java_file Long 606
run_script write "$WORK/empty.xml" "$WORK/len.json"
assert_eq "a second tenth on top of the first is refused" "1" "$RC"

echo "-- a rename after growth inherits the record, not the current value"
java_file Long 540
mv "$SRC/Long.java" "$SRC/Renamed.java"
run_script write "$WORK/empty.xml" "$WORK/len.json"
assert_eq "exits 0" "0" "$RC"
assert_file_has "recorded under the new name" "$SIZES" 'com/x/Renamed.java'
assert_file_has "with the old record" "$SIZES" '501'
assert_file_lacks "not the value it has now" "$SIZES" '540'

echo "-- the other limits at their edges"
# edge CHECK RECORD ELEMENT_FUNCTION VALUE WANTED_EXIT
edge() {
    clear_tree
    printf '{"com/x/Foo.java": {"%s": [%s]}}\n' "$1" "$2" > "$SIZES"
    write_budget edge.json "{\"com/x/Foo.java\": {\"$1\": 1}}"
    xml_report "$WORK/edge.xml" "$(xml_file "$FOO" "$($3 "$4")")"
    run_script check "$WORK/edge.xml" "$WORK/edge.json"
    assert_eq "$1 $4 against $2" "$5" "$RC"
}
fanout() { finding 9 metrics.ClassFanOutComplexity "Class Fan-Out Complexity is $1 (max allowed is 25)."; }
edge MethodLength 70 method_length 77 0
edge MethodLength 70 method_length 78 1
edge ClassFanOutComplexity 30 fanout 33 0
edge ClassFanOutComplexity 30 fanout 34 1
edge NPathComplexity 400 npath 400 0
edge NPathComplexity 400 npath 401 1
edge CyclomaticComplexity 20 cyclomatic 21 1
edge ParameterNumber 9 params 10 1

echo "-- a missing sizes file is not a fresh start"
clear_tree
java_file Long 3000
write_budget lost.json '{"com/x/Long.java": {"FileLength": 1}}'
run_script write "$WORK/empty.xml" "$WORK/lost.json"
assert_eq "write refuses" "1" "$RC"
assert_contains "says why" "$OUT" "is missing but the budget is not empty"
assert_eq "no sizes file is made" "no" "$([[ -e "$SIZES" ]] && echo yes || echo no)"
clear_tree

clear_tree
write_budget grow.json '{"com/x/Foo.java": {"MethodLength": 2, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"ParameterNumber": 1}}'
echo "-- a value with no recorded size"
run_script check "$WORK/result.xml" "$WORK/grow.json"
assert_eq "exits 1" "1" "$RC"
assert_contains "says so" "$OUT" "(no recorded size)"

echo "-- smaller than recorded passes, and write tightens"
printf '%s\n' '{"com/x/Foo.java": {"MethodLength": [90, 65], "CyclomaticComplexity": [13]}, "com/x/Bar.java": {"ParameterNumber": [8]}, "com/x/Gone.java": {"NPathComplexity": [900]}}' > "$SIZES"
run_script check "$WORK/result.xml" "$WORK/grow.json"
assert_eq "exits 0" "0" "$RC"
assert_contains "notes it" "$OUT" "smaller than recorded"
run_script write "$WORK/result.xml" "$WORK/grow.json"
assert_eq "write exits 0" "0" "$RC"
assert_file_lacks "the old size is gone" "$SIZES" '90'
assert_file_lacks "and the vanished file" "$SIZES" 'Gone.java'

echo "-- a move keeps its size; a swap cannot launder growth"
write_budget move.json '{"com/x/Old.java": {"NPathComplexity": 1}, "com/x/Foo.java": {"NPathComplexity": 1}}'
printf '%s\n' '{"com/x/Old.java": {"NPathComplexity": [450]}, "com/x/Foo.java": {"NPathComplexity": [300]}}' > "$SIZES"
xml_report "$WORK/moved.xml" "$(xml_file "$FOO" "$(npath 450)" "$(npath 300)")"
run_script write "$WORK/moved.xml" "$WORK/move.json"
assert_eq "a move into a file that has its own finding is accepted" "0" "$RC"
printf '%s\n' '{"com/x/Old.java": {"NPathComplexity": [450]}, "com/x/Foo.java": {"NPathComplexity": [300]}}' > "$SIZES"
write_budget move.json '{"com/x/Old.java": {"NPathComplexity": 1}, "com/x/Foo.java": {"NPathComplexity": 1}}'
xml_report "$WORK/swap.xml" "$(xml_file "$FOO" "$(npath 400)")"
run_script write "$WORK/swap.xml" "$WORK/move.json"
assert_eq "one finding fixed does not let another grow" "1" "$RC"
assert_contains "names the grown one" "$OUT" "Foo.java NPathComplexity: 400 grew"
xml_report "$WORK/bigger.xml" "$(xml_file "$BAR" "$(npath 451)" "$(npath 300)")"
run_script write "$WORK/bigger.xml" "$WORK/move.json"
assert_eq "a move cannot get bigger on the way" "1" "$RC"

echo "-- a thousands separator is read"
clear_tree
xml_report "$WORK/big.xml" "$(xml_file "$FOO" "$(npath '442,368')")"
rm -f "$WORK/big.json"
run_script write "$WORK/big.xml" "$WORK/big.json"
assert_file_has "the whole number" "$SIZES" '442368'
write_budget big.json '{"com/x/Foo.java": {"NPathComplexity": 1}}'
xml_report "$WORK/unread.xml" "$(xml_file "$FOO" "$(finding 1 metrics.NPathComplexity 'zu komplex')")"
run_script check "$WORK/unread.xml" "$WORK/big.json"
assert_eq "an unreadable message exits 2, never a silent zero" "2" "$RC"

# ── exemptions ───────────────────────────────────────────────────────────────────────────────────────────────
# exempt ENTRY...: writes the exemptions file
exempt() { local IFS=,; printf '[%s]\n' "$*" > "$EXEMPT"; }
# entry FILE LIMIT CEILING [extra JSON members]
entry() { printf '{"file": "com/x/%s.java", "limit": "%s", "ceiling": %s, "reason": "why"%s}' "$1" "$2" "$3" "${4:-}"; }
write_budget none.json '{}'
xml_report "$WORK/ex.xml" "$(xml_file "$FOO" "$(npath 300)")"
clear_tree

echo "-- an exempt finding is in neither the budget nor the sizes"
exempt "$(entry Foo NPathComplexity 330)"
run_script check "$WORK/ex.xml" "$WORK/none.json"
assert_eq "exits 0" "0" "$RC"
assert_contains "not counted" "$OUT" "result=0 budget=0"
rm "$WORK/none.json"
run_script write "$WORK/ex.xml" "$WORK/none.json"
assert_file_lacks "not written to the budget" "$WORK/none.json" 'Foo.java'
assert_file_lacks "not written to the sizes" "$SIZES" 'Foo.java'

echo "-- over the ceiling"
exempt "$(entry Foo NPathComplexity 299)"
run_script check "$WORK/ex.xml" "$WORK/none.json"
assert_eq "exits 1" "1" "$RC"
assert_contains "names value and ceiling" "$OUT" "com/x/Foo.java NPathComplexity: 300 (ceiling 299)"

echo "-- a file-length ceiling"
java_file Long 520
exempt "$(entry Long FileLength 519)" "$(entry Foo NPathComplexity 330)"
run_script check "$WORK/ex.xml" "$WORK/none.json"
assert_eq "exits 1" "1" "$RC"
assert_contains "names it" "$OUT" "com/x/Long.java FileLength: 520 (ceiling 519)"
rm "$SRC/Long.java"

echo "-- a stale exemption"
exempt "$(entry Foo NPathComplexity 330)" "$(entry Gone NPathComplexity 330)"
run_script check "$WORK/ex.xml" "$WORK/none.json"
assert_eq "exits 1" "1" "$RC"
assert_contains "names it" "$OUT" "com/x/Gone.java NPathComplexity: 0 findings (exempts 1)"
exempt "$(entry Foo NPathComplexity 330 ', "findings": 2')"
run_script check "$WORK/ex.xml" "$WORK/none.json"
assert_eq "fewer findings than exempted is stale too" "1" "$RC"

echo "-- an exemption covers only as many findings as it says"
xml_report "$WORK/two.xml" "$(xml_file "$FOO" "$(npath 300)" "$(npath 210)")"
exempt "$(entry Foo NPathComplexity 330)"
run_script check "$WORK/two.xml" "$WORK/none.json"
assert_eq "exits 1" "1" "$RC"
assert_contains "the second is new debt" "$OUT" "com/x/Foo.java NPathComplexity: 1 (budget 0)"

echo "-- an exemption without a reason, and other malformed entries"
for bad_entry in \
    '{"file": "com/x/Foo.java", "limit": "NPathComplexity", "ceiling": 330}' \
    '{"file": "com/x/Foo.java", "limit": "NPathComplexity", "ceiling": 330, "reason": "  "}' \
    '{"file": "com/x/Foo.java", "limit": "NPathComplexity", "reason": "why"}' \
    '{"file": "com/x/Foo.java", "limit": "NPath", "ceiling": 330, "reason": "why"}' \
    "$(entry Foo NPathComplexity 330 ', "celing": 1')" \
    "$(entry Foo NPathComplexity 330),$(entry Foo NPathComplexity 900)"; do
    printf '[%s]\n' "$bad_entry" > "$EXEMPT"
    run_script check "$WORK/ex.xml" "$WORK/none.json"
    assert_eq "exits 2: $bad_entry" "2" "$RC"
    assert_not_contains "no traceback" "$OUT" "Traceback"
done
printf '[{"file": "com/x/Foo.java", "limit": "NPathComplexity", "ceiling": 330}]\n' > "$EXEMPT"
run_script check "$WORK/ex.xml" "$WORK/none.json"
assert_contains "says what is missing" "$OUT" "has no reason"
clear_tree

# ── exemptions, sizes and moves: the edges ───────────────────────────────────────────────────────────────────
echo "-- the largest finding is the exempt one, whatever order they arrive in"
clear_tree
write_budget one.json '{"com/x/Foo.java": {"NPathComplexity": 1}}'
printf '{"com/x/Foo.java": {"NPathComplexity": [210]}}\n' > "$SIZES"
xml_report "$WORK/unsorted.xml" "$(xml_file "$FOO" "$(npath 210)" "$(npath 300)")"
exempt "$(entry Foo NPathComplexity 250)"
run_script check "$WORK/unsorted.xml" "$WORK/one.json"
assert_eq "exits 1" "1" "$RC"
assert_contains "300 is held to the ceiling" "$OUT" "NPathComplexity: 300 (ceiling 250)"
exempt "$(entry Foo NPathComplexity 300)"
run_script check "$WORK/unsorted.xml" "$WORK/one.json"
assert_eq "a value exactly at its ceiling passes, 210 counted and recorded" "0" "$RC"

echo "-- findings: 0 and a badly shaped sizes file are refused"
exempt "$(entry Foo NPathComplexity 330 ', "findings": 0')"
run_script check "$WORK/ex.xml" "$WORK/none.json"
assert_eq "findings 0 exits 2" "2" "$RC"
rm "$EXEMPT"
for shape in '{"com/x/Foo.java": {"NPathComplexity": 300}}' '{"com/x/Foo.java": {"NPathComplexity": []}}' \
    '{"com/x/Foo.java": {"NPathComplexity": [true]}}' '{"com/x/Foo.java": {"NPathComplexity": [0]}}' \
    '{"com/x/Foo.java": [300]}' '[1]'; do
    printf '%s\n' "$shape" > "$SIZES"
    run_script check "$WORK/ex.xml" "$WORK/none.json"
    assert_eq "sizes exits 2: $shape" "2" "$RC"
done

echo "-- Checkstyle's own FileLength finding is ignored: this script counts it"
clear_tree
xml_report "$WORK/theirs.xml" "$(xml_file "$FOO" "$(finding 1 sizes.FileLength 'File length is 900 lines (max allowed is 500).')")"
write_budget none.json '{}'
run_script check "$WORK/theirs.xml" "$WORK/none.json"
assert_eq "exits 0" "0" "$RC"

echo "-- room left behind is used once, and only by the same limit"
clear_tree
write_budget room.json '{"com/x/Old.java": {"NPathComplexity": 2}}'
printf '{"com/x/Old.java": {"NPathComplexity": [450]}}\n' > "$SIZES"
xml_report "$WORK/twice.xml" "$(xml_file "$FOO" "$(npath 450)")" "$(xml_file "$BAR" "$(npath 440)")"
run_script write "$WORK/twice.xml" "$WORK/room.json"
assert_eq "one record cannot serve two arrivals" "1" "$RC"
xml_report "$WORK/other.xml" "$(xml_file "$FOO" "$(cyclomatic 13)")"
write_budget room.json '{"com/x/Old.java": {"NPathComplexity": 1}}'
run_script write "$WORK/other.xml" "$WORK/room.json"
assert_eq "one limit's room does not serve another" "1" "$RC"
assert_contains "refused by name, not by a crash" "$OUT" "Foo.java CyclomaticComplexity: 13 is larger than anything that left"

# ── compare: warnings for rises against the base branch, never a failure ─────────────────────────────────────
BASE="$FAKE/backend/target/metrics-base"
# compare_run: runs `compare` in the fixture tree
compare_run() {
    OUT="$(python3 -I "$BUDGET_PY" compare 2>&1)"
    RC=$?
}
clear_tree
rm -rf "$BASE"
echo "-- a base without the files is quiet"
exempt "$(entry Foo NPathComplexity 330)"
printf '{"com/x/Bar.java": {"NPathComplexity": [300]}}\n' > "$SIZES"
compare_run
assert_eq "exits 0" "0" "$RC"
assert_not_contains "no warning" "$OUT" "::warning::"

mkdir -p "$BASE"
cp "$EXEMPT" "$BASE/exemptions.json"
cp "$SIZES" "$BASE/sizes.json"
echo "-- nothing changed, or only lowered or moved: quiet"
exempt "$(entry Foo NPathComplexity 320)"
printf '{"com/x/Moved.java": {"NPathComplexity": [290]}}\n' > "$SIZES"
compare_run
assert_eq "exits 0" "0" "$RC"
assert_not_contains "no warning" "$OUT" "::warning::"

echo "-- every rise is named"
exempt "$(entry Foo NPathComplexity 331 ', "findings": 2')" "$(entry New CyclomaticComplexity 20)"
printf '{"com/x/Bar.java": {"NPathComplexity": [301]}, "com/x/Other.java": {"FileLength": [600]}}\n' > "$SIZES"
compare_run
assert_eq "still exits 0" "0" "$RC"
assert_contains "a new exemption" "$OUT" "::warning::new exemption: com/x/New.java CyclomaticComplexity (ceiling 20)"
assert_contains "a higher ceiling" "$OUT" "com/x/Foo.java NPathComplexity: ceiling raised from 330 to 331"
assert_contains "more findings" "$OUT" "com/x/Foo.java NPathComplexity: findings raised from 1 to 2"
assert_contains "a higher size" "$OUT" "::warning::recorded size raised: com/x/Bar.java NPathComplexity 301"
assert_contains "a size nothing left behind" "$OUT" "recorded size raised: com/x/Other.java FileLength 600"
assert_eq "one line each" "5" "$(printf '%s\n' "$OUT" | grep -c '::warning::')"

echo "-- a size raised within the allowance is still a rise: records never rise"
printf '{"com/x/Other.java": {"FileLength": [600]}}\n' > "$BASE/sizes.json"
printf '{"com/x/Other.java": {"FileLength": [601]}}\n' > "$SIZES"
rm "$EXEMPT" "$BASE/exemptions.json"
compare_run
assert_contains "warned" "$OUT" "recorded size raised: com/x/Other.java FileLength 601"
rm -rf "$BASE"
clear_tree

# ── the committed budget is well-formed ──────────────────────────────────────────────────────────────────────
echo "-- the committed budget"
python3 -I -c "import json,sys; d=json.load(open(sys.argv[1])); assert all(isinstance(n,int) and n>0 for c in d.values() for n in c.values())" \
    "$SCRIPTS/../backend/checkstyle-metrics-budget.json"
assert_eq "holds positive integers only" "0" "$?"

# excludedClasses in checkstyle-metrics.xml is matched by simple name, so a type of the same name would silently stop
# counting towards fan-out: a project declaration anywhere in a file, or an import of a library type that is not the
# annotation the entry is there for.
cat > "$WORK/clash.py" <<'PY'
import os, re, sys
xml_path, root = sys.argv[1], sys.argv[2]
ANNOTATION_PACKAGES = ("com.fasterxml.jackson.annotation", "jakarta.persistence", "jakarta.validation", "lombok",
                       "org.hibernate.annotations")
xml = open(xml_path, encoding="utf-8").read()
excluded = set(re.split(r"[,\s]+", re.search(r'name="excludedClasses" value="([^"]+)"', xml).group(1).strip()))
noise = re.compile(r'//[^\n]*|/\*.*?\*/|"""(?:\\.|[^\\])*?"""|"(?:\\.|[^"\\\n])*"|\'(?:\\.|[^\'\\\n])*\'', re.S)
clash = []
for folder, _, names in os.walk(root):
    for name in sorted(names):
        if not name.endswith(".java"):
            continue
        code = noise.sub(" ", open(os.path.join(folder, name), encoding="utf-8").read())
        for found in re.findall(r"\b(?:class|record|enum|interface)\s+([A-Za-z_]\w*)", code):
            if found in excluded:
                clash.append(f"{name} declares {found}")
        for package, simple in re.findall(r"^\s*import\s+([\w.]+)\.(\w+)\s*;", code, re.M):
            if simple not in excluded or package == "java" or package.startswith("java."):
                continue
            spring = package.startswith("org.springframework.") and (
                ".annotation" in package or package in ("org.springframework.boot.autoconfigure",
                                                        "org.springframework.boot.context.properties",
                                                        "org.springframework.context.event",
                                                        "org.springframework.data.repository.query",
                                                        "org.springframework.data.jpa.repository"))
            if not (spring or package in ANNOTATION_PACKAGES or package.startswith("jakarta.validation.")):
                clash.append(f"{name} imports {package}.{simple}")
print("\n".join(clash) if clash else "no clash")
sys.exit(1 if clash else 0)
PY
XML="$SCRIPTS/../backend/checkstyle-metrics.xml"
OUT="$(python3 -I "$WORK/clash.py" "$XML" "$SCRIPTS/../backend/src/main/java")"
assert_eq "no type in the tree takes a name fan-out excludes ($OUT)" "0" "$?"
# hidden CODE: the check must catch it
hidden() {
    rm -rf "$WORK/clash" && mkdir -p "$WORK/clash"
    printf '%s\n' "$1" > "$WORK/clash/T.java"
    python3 -I "$WORK/clash.py" "$XML" "$WORK/clash" > /dev/null
    assert_eq "caught: $1" "1" "$?"
}
hidden '@Getter public class Table {}'
hidden '@Builder record Order(int a) {}'
hidden 'non-sealed interface Module {}'
hidden 'class Outer { private record Value(int a) {} }'
hidden 'import org.springframework.data.domain.Sort.Order;'
hidden 'import com.anthropic.models.Builder;'
rm -rf "$WORK/clash" && mkdir -p "$WORK/clash"
printf '%s\n' '// class Table' '/* record Order */' 'class Fine { String s = "enum Value"; }' > "$WORK/clash/T.java"
python3 -I "$WORK/clash.py" "$XML" "$WORK/clash" > /dev/null
assert_eq "a name in a comment or a string is not a type" "0" "$?"

finish_tests
