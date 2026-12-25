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
echo "-- a long file grows"
java_file Long 502
run_script check "$WORK/empty.xml" "$WORK/len.json"
assert_eq "exits 1" "1" "$RC"
assert_contains "names both sizes" "$OUT" "com/x/Long.java FileLength: 502 (recorded 501)"
run_script write "$WORK/empty.xml" "$WORK/len.json"
assert_eq "write refuses the growth" "1" "$RC"
assert_file_has "and leaves the recorded size" "$SIZES" '501'

echo "-- a method grows"
clear_tree
record_sizes
write_budget grow.json '{"com/x/Foo.java": {"MethodLength": 2, "CyclomaticComplexity": 1}, "com/x/Bar.java": {"ParameterNumber": 1}}'
xml_report "$WORK/grown.xml" \
    "$(xml_file "$FOO" "$(method_length 70)" "$(method_length 66)" "$(cyclomatic 13)")" \
    "$(xml_file "$BAR" "$(params 8)")"
run_script check "$WORK/grown.xml" "$WORK/grow.json"
assert_eq "exits 1" "1" "$RC"
assert_contains "the second-largest is compared with the second-largest" "$OUT" "Foo.java MethodLength: 66 (recorded 65)"
run_script write "$WORK/grown.xml" "$WORK/grow.json"
assert_eq "write refuses" "1" "$RC"

echo "-- a value with no recorded size"
rm "$SIZES"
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
write_budget big.json '{"com/x/Foo.java": {"NPathComplexity": 1}}'
run_script write "$WORK/big.xml" "$WORK/big.json"
assert_file_has "the whole number" "$SIZES" '442368'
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

# ── the committed budget is well-formed ──────────────────────────────────────────────────────────────────────
echo "-- the committed budget"
python3 -I -c "import json,sys; d=json.load(open(sys.argv[1])); assert all(isinstance(n,int) and n>0 for c in d.values() for n in c.values())" \
    "$SCRIPTS/../backend/checkstyle-metrics-budget.json"
assert_eq "holds positive integers only" "0" "$?"

# excludedClasses in checkstyle-metrics.xml is matched by simple name, so a project type of the same name would
# silently stop counting towards fan-out.
python3 -I - "$SCRIPTS/.." <<'PY'
import os, re, sys
repo = sys.argv[1]
xml = open(os.path.join(repo, "backend", "checkstyle-metrics.xml"), encoding="utf-8").read()
excluded = set(re.split(r"[,\s]+", re.search(r'name="excludedClasses" value="([^"]+)"', xml).group(1).strip()))
declared = set()
for folder, _, names in os.walk(os.path.join(repo, "backend", "src", "main", "java")):
    for name in names:
        if name.endswith(".java"):
            text = open(os.path.join(folder, name), encoding="utf-8").read()
            declared.update(re.findall(r"^\s*(?:(?:public|protected|private|static|final|sealed|abstract)\s+)*"
                                       r"(?:class|record|enum|interface|@interface)\s+(\w+)", text, re.M))
clash = sorted(declared & excluded)
print("project types hidden from fan-out: " + ", ".join(clash) if clash else "no clash")
sys.exit(1 if clash or len(declared) < 100 else 0)
PY
assert_eq "no project type shares a name fan-out excludes" "0" "$?"

finish_tests
