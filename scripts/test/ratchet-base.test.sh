#!/bin/bash
# Tests for scripts/quality/ratchet_base.sh: the base file the CI ratchet steps compare against.
#
# The defect it prevents: on a pull_request run the checkout is GitHub's merge commit, and reading the base from a
# freshly fetched origin/main races with other PRs merging mid-run. The script must read HEAD^1 on a merge commit,
# origin/<base> otherwise, report "no base file" (exit 3) apart from a git failure, and never confuse the two.
# Fixtures are throwaway git repos with a local bare remote.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$(cd "$HERE/.." && pwd)/quality/ratchet_base.sh"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null

# commit_file DIR CONTENT MESSAGE: write DIR/count.json and commit it
commit_file() {
    printf '%s\n' "$2" > "$1/count.json"
    git -C "$1" add count.json
    git -C "$1" commit -q -m "$3"
}

# run_script DIR [BASE_REF]: output in OUT, exit code in RC, base file at $WORK/out.json
run_script() {
    rm -f "$WORK/out.json"
    if [[ -n "${2:-}" ]]; then
        OUT="$(cd "$1" && BASE_REF="$2" bash "$SCRIPT" count.json "$WORK/out.json" 2>&1)"
    else
        OUT="$(cd "$1" && env -u BASE_REF bash "$SCRIPT" count.json "$WORK/out.json" 2>&1)"
    fi
    RC=$?
}

# ── 1. the race: a merge commit whose base branch has since moved on ─────────────────────────────────────────
REPO="$WORK/race"
git init -q -b main "$REPO"
commit_file "$REPO" 'A' "base A"
git -C "$REPO" checkout -q -b pr
printf 'x\n' > "$REPO/other.txt"
git -C "$REPO" add other.txt
git -C "$REPO" commit -q -m "pr change"
git -C "$REPO" checkout -q main
git -C "$REPO" merge -q --no-ff -m "merge ref" pr   # HEAD^1 = base A, HEAD^2 = pr tip
MERGE_PARENT="$(git -C "$REPO" rev-parse HEAD^1)"
git -C "$REPO" branch built-on-merge                 # the checked-out merge commit
git -C "$REPO" checkout -q -B main HEAD^1
commit_file "$REPO" 'B' "another PR lowered the count"
git -C "$REPO" checkout -q built-on-merge
git -C "$REPO" update-ref refs/remotes/origin/main main   # origin/main has moved on to B

echo "-- merge commit (the race)"
run_script "$REPO" main
assert_eq "exits 0" "0" "$RC"
assert_eq "returns the merge parent's file (A), not the moved-on origin/main (B)" "A" "$(cat "$WORK/out.json" 2>/dev/null)"
assert_contains "prints the merge parent" "$OUT" "ratchet base: HEAD^1 (merge parent $MERGE_PARENT)"
run_script "$REPO"
assert_eq "needs no BASE_REF on a merge commit" "0" "$RC"

# ── 2. a non-merge commit uses origin/<base> ─────────────────────────────────────────────────────────────────
REMOTE="$WORK/remote.git"
git init -q --bare -b main "$REMOTE"
SEED="$WORK/seed"
git init -q -b main "$SEED"
commit_file "$SEED" 'A' "base A"
git -C "$SEED" remote add origin "$REMOTE"
git -C "$SEED" push -q origin main
CLONE="$WORK/clone"
git clone -q "$REMOTE" "$CLONE"
git -C "$CLONE" checkout -q -b feature
commit_file "$CLONE" 'HEAD-VALUE' "feature change"
commit_file "$SEED" 'B' "base moves on"
git -C "$SEED" push -q origin main

echo "-- non-merge commit"
run_script "$CLONE" main
assert_eq "exits 0" "0" "$RC"
assert_eq "returns the freshly fetched origin/main" "B" "$(cat "$WORK/out.json" 2>/dev/null)"
assert_contains "prints origin/main" "$OUT" "ratchet base: origin/main"
run_script "$CLONE"
assert_eq "no BASE_REF on a non-merge checkout fails" "1" "$RC"
assert_not_contains "and is not a first PR" "$OUT" "first PR"

# ── 3. the base verifiably has no file: the first-PR exit code ───────────────────────────────────────────────
printf 'x\n' > "$SEED/unrelated.txt"
git -C "$SEED" rm -q count.json
git -C "$SEED" add unrelated.txt
git -C "$SEED" commit -q -m "drop the count file"
git -C "$SEED" push -q origin main

echo "-- base without the file"
run_script "$CLONE" main
assert_eq "exits 3" "3" "$RC"
assert_contains "says first PR" "$OUT" "first PR"
assert_file_missing "writes no base file" "$WORK/out.json"

# ── 4. git failures are never a first PR ─────────────────────────────────────────────────────────────────────
echo "-- git failures"
run_script "$CLONE" no-such-branch
assert_eq "an unfetchable base ref fails (not 3)" "128" "$RC"
assert_not_contains "and is not a first PR" "$OUT" "first PR"
git -C "$CLONE" remote set-url origin "$WORK/missing.git"
run_script "$CLONE" main
assert_eq "an unreachable remote fails (not 3)" "128" "$RC"
assert_not_contains "and is not a first PR" "$OUT" "first PR"
mkdir "$WORK/plain"
run_script "$WORK/plain" main
assert_eq "outside a git repository fails (not 3)" "128" "$RC"
assert_not_contains "and is not a first PR" "$OUT" "first PR"

finish_tests
