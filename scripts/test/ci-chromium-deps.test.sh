#!/bin/bash
# Tests for scripts/ci-chromium-deps.sh: a cache hit fetches nothing, a miss downloads then installs from
# files, a slow or failing mirror is given up on for the next, and total failure is loud.
# `npx` and `dpkg` are fakes on PATH; `timeout` is the real one. No network, no root.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export WORK
mkdir -p "$WORK/bin" "$WORK/conf"

# The fake Playwright: attempt N does what $WORK/plan's Nth word says (else its last).
# ok: writes two .deb files where apt was told to; none: nothing to fetch; slow: hangs; fail: exits 1.
cat > "$WORK/bin/npx" <<'FAKE'
#!/bin/bash
n=$(( $(cat "$WORK/count" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$WORK/count"
echo "$*" >> "$WORK/npx.log"
cat "$WORK/mirrors" >> "$WORK/seen-mirrors"
cp "$WORK"/conf/99zz-ci-chromium-deps "$WORK/seen-conf"
read -r -a plan < "$WORK/plan"
word="${plan[$((n - 1))]:-${plan[${#plan[@]} - 1]}}"
dir="$(sed -n 's/^Dir::Cache::Archives "\(.*\)";$/\1/p' "$WORK/seen-conf")"
case "$word" in
    ok) touch "$dir/a_1.deb" "$dir/b_2.deb" ;;
    none) ;;
    slow) sleep 30 ;;
    *) exit 1 ;;
esac
FAKE
# The fake dpkg: records each install, and fails once if told to.
cat > "$WORK/bin/dpkg" <<'FAKE'
#!/bin/bash
echo "$*" >> "$WORK/dpkg.log"
if [[ -f "$WORK/dpkg-fails-once" ]]; then
    rm "$WORK/dpkg-fails-once"
    exit 100
fi
FAKE
chmod +x "$WORK/bin/npx" "$WORK/bin/dpkg"

reset_case() {
    rm -rf "$WORK/cache" "$WORK"/count "$WORK"/seen-* "$WORK"/dpkg-fails-once "$WORK"/conf/*
    : > "$WORK/npx.log"
    : > "$WORK/dpkg.log"
    echo "http://runner.example/ubuntu/" > "$WORK/mirrors"
}

# run_case WORD...: what each download attempt does. Sets OUT, RC, DOWNLOADS.
run_case() {
    echo "$*" > "$WORK/plan"
    OUT="$(PATH="$WORK/bin:$PATH" CHROMIUM_DEPS_SUDO="" CHROMIUM_DEPS_TIMEOUT=1 \
        CHROMIUM_DEPS_APT_CONF="$WORK/conf" CHROMIUM_DEPS_MIRRORLIST="$WORK/mirrors" \
        CHROMIUM_DEPS_MIRRORS="http://second.example/ubuntu/ http://third.example/ubuntu/" \
        bash "$SCRIPTS/ci-chromium-deps.sh" "$WORK/cache" 2>&1)"
    RC=$?
    DOWNLOADS="$(wc -l < "$WORK/npx.log" | tr -d ' ')"
}

reset_case
run_case ok
assert_eq "miss: exits 0" "0" "$RC"
assert_eq "miss: one download" "1" "$DOWNLOADS"
assert_eq "miss: Playwright's own list" "playwright install-deps chromium" "$(cat "$WORK/npx.log")"
assert_contains "miss: apt told to download only" "$(cat "$WORK/seen-conf")" 'APT::Get::Download-Only "true";'
assert_contains "miss: installs from the cached files" "$(cat "$WORK/dpkg.log")" "--force-confold -i $WORK/cache/a_1.deb $WORK/cache/b_2.deb"
assert_eq "miss: marks the cache complete" "yes" "$([[ -f "$WORK/cache/.complete" ]] && echo yes)"
assert_eq "miss: leaves no apt configuration behind" "" "$(ls "$WORK/conf")"

# Hit: the cache the last case left.
: > "$WORK/npx.log"
: > "$WORK/dpkg.log"
run_case fail
assert_eq "hit: exits 0" "0" "$RC"
assert_eq "hit: fetches nothing" "0" "$DOWNLOADS"
assert_contains "hit: installs from the cached files" "$(cat "$WORK/dpkg.log")" "-i $WORK/cache/a_1.deb"

: > "$WORK/npx.log"
rm -f "$WORK/count"
touch "$WORK/dpkg-fails-once"
run_case ok
assert_eq "hit that will not install: exits 0" "0" "$RC"
assert_eq "hit that will not install: downloads afresh" "1" "$DOWNLOADS"

reset_case
run_case none
assert_eq "nothing missing: exits 0" "0" "$RC"
assert_eq "nothing missing: dpkg is not run" "" "$(cat "$WORK/dpkg.log")"

reset_case
run_case slow ok
assert_eq "slow first mirror: exits 0" "0" "$RC"
assert_eq "slow first mirror: two attempts" "2" "$DOWNLOADS"
assert_eq "slow first mirror: the second uses the next mirror" \
    "http://runner.example/ubuntu/ http://second.example/ubuntu/ " "$(tr '\n' ' ' < "$WORK/seen-mirrors")"

reset_case
run_case fail slow fail
assert_eq "total failure: exits 1" "1" "$RC"
assert_eq "total failure: every mirror tried" "3" "$DOWNLOADS"
assert_contains "total failure: says so as an error" "$OUT" "::error::Chromium's system packages could not be downloaded"
assert_eq "total failure: installs nothing" "" "$(cat "$WORK/dpkg.log")"
assert_eq "total failure: no complete marker" "" "$([[ -f "$WORK/cache/.complete" ]] && echo yes)"
assert_eq "total failure: leaves no apt configuration behind" "" "$(ls "$WORK/conf")"

reset_case
touch "$WORK/dpkg-fails-once"
run_case ok
assert_eq "downloaded but will not install: exits 1" "1" "$RC"
assert_eq "downloaded but will not install: not marked complete" "" "$([[ -f "$WORK/cache/.complete" ]] && echo yes)"

finish_tests
