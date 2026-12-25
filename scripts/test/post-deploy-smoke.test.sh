#!/bin/bash
# Shell-level tests for scripts/post-deploy-smoke.sh that need no server (the behavioural cases against a live
# stack and a stub site are in frontend/src/test/e2e/smoke/deploy-smoke.spec.js): how the script treats its own
# environment and its deadline, with a stub `curl` that only records how it was called.

# SC2016: the single-quoted bad password is meant literally.
# shellcheck disable=SC2016
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

BIN="$(mktemp -d)"
LOG="${BIN}/curl.log"
trap 'rm -rf "$BIN"' EXIT
ORIGINAL_PATH="$PATH"

# A curl that records its arguments and answers like a dead network (no body, exit 7).
cat > "$BIN/curl" <<'EOF'
#!/bin/bash
echo "curl $*" >> "$CURL_LOG"
printf '000'
exit 7
EOF
chmod +x "$BIN/curl"
export CURL_LOG="$LOG" APP_URL_BASE="http://127.0.0.1:9"

run_smoke() {
    OUT="$(bash "$SCRIPTS/post-deploy-smoke.sh" 2>&1)"
    RC=$?
}

echo "-- mktemp fails: inconclusive (3), not a crash with some other code"
printf '#!/bin/bash\nexit 1\n' > "$BIN/mktemp"
chmod +x "$BIN/mktemp"
export PATH="$BIN:$ORIGINAL_PATH"
run_smoke
assert_eq "exit 3" 3 "$RC"
assert_eq "no request was made without a working directory" "" "$(cat "$LOG" 2>/dev/null)"
rm -f "$BIN/mktemp"

echo "-- every request is --compressed and has a max-time of at least 10 s, even with the deadline close"
: > "$LOG"
SMOKE_DEADLINE_SECONDS=12 SMOKE_RETRY_SECONDS=0 run_smoke
assert_eq "exit 3 (no response)" 3 "$RC"
assert_file_has "curl was given --compressed" "$LOG" "--compressed"
assert_file_has "the first request got the full 20 s, not what was left of a 12 s deadline" "$LOG" "--max-time 20"
assert_file_lacks "no request was clamped below 10 s" "$LOG" "--max-time 1 "
assert_file_lacks "...nor to 2" "$LOG" "--max-time 2 "

echo "-- fewer than 10 s left: no new probe is started at all"
: > "$LOG"
SMOKE_DEADLINE_SECONDS=5 run_smoke
assert_eq "exit 3" 3 "$RC"
assert_contains "says why" "$OUT" "less than 10s left"
assert_eq "curl was never called" "" "$(cat "$LOG")"

echo "-- a password the SSH forwarding can mangle is refused before anything is called"
: > "$LOG"
SMOKE_DEPLOY_PASSWORD='bad$pw' run_smoke
assert_eq "exit 4" 4 "$RC"
assert_contains "names the cause" "$OUT" "characters the SSH forwarding can mangle"
assert_not_contains "never prints it" "$OUT" 'bad$pw'
assert_eq "curl was never called" "" "$(cat "$LOG")"

echo "-- the running build: git.commit.id as a plain string (GitCommitInfoContributor's shape) is read"
SHA=0123456789abcdef0123456789abcdef01234567
printf '#!/bin/bash\necho %s\n' "$SHA" > "$BIN/git"
# Answers /actuator/info with $INFO_BODY and everything else with a 404.
cat > "$BIN/curl" <<'EOF'
#!/bin/bash
out=/dev/null
while [ $# -gt 1 ]; do
    [ "$1" = -o ] && out="$2"
    shift
done
case "$1" in
    */actuator/info) printf '%s' "$INFO_BODY" > "$out"; printf '200' ;;
    *) printf '404' ;;
esac
EOF
chmod +x "$BIN/git" "$BIN/curl"
export INFO_BODY="{\"git\":{\"commit\":{\"id\":\"${SHA}\",\"time\":\"2026-11-08T09:30:15Z\"}}}"
SMOKE_RETRY_SECONDS=0 RELEASE_VERSION=v0.0.0 run_smoke
assert_contains "the served commit matches the tag" "$OUT" "ok  running build: /actuator/info git.commit.id ${SHA} matches v0.0.0"
INFO_BODY='{"git":{"commit":{"id":"fedcba9876543210fedcba9876543210fedcba98"}}}'
SMOKE_RETRY_SECONDS=0 RELEASE_VERSION=v0.0.0 run_smoke
assert_contains "another commit fails the probe" "$OUT" "FAIL running build"

# The script compares numbers with [[ ]], which reads them as arithmetic: 08 is an error and 010 is 8. The two that
# come from outside (the retry interval and the max-age header) must still be read as decimal.
rm -f "$BIN/git"
cat > "$BIN/curl" <<'EOF2'
#!/bin/bash
printf '000'
exit 7
EOF2
# A sleep that records what it was asked for, then moves the fake clock past every retry window.
cat > "$BIN/sleep" <<'EOF2'
#!/bin/bash
echo "$1" >> "$SLEEP_LOG"
echo 1000 > "$SLEEP_LOG.offset"
EOF2
cat > "$BIN/date" <<'EOF2'
#!/bin/bash
echo $(( $(/bin/date +%s) + $(cat "$SLEEP_LOG.offset" 2>/dev/null || echo 0) ))
EOF2
chmod +x "$BIN/curl" "$BIN/sleep" "$BIN/date"
export SLEEP_LOG="${BIN}/sleep.log"
for pair in 08:8 010:10; do
    interval="${pair%:*}"
    echo "-- SMOKE_RETRY_INTERVAL=${interval} is decimal: the first retry waits that long, not the whole window"
    rm -f "$SLEEP_LOG" "$SLEEP_LOG.offset"
    SMOKE_RETRY_SECONDS=30 SMOKE_RETRY_INTERVAL="$interval" SMOKE_DEADLINE_SECONDS=600 run_smoke
    assert_eq "exit 3" 3 "$RC"
    assert_eq "slept ${pair#*:} seconds" "${pair#*:}" "$(head -1 "$SLEEP_LOG")"
    assert_not_contains "no arithmetic error" "$OUT" "value too great"
done
rm -f "$BIN/sleep" "$BIN/date"

# A shell page and its bundle, with the bundle's Cache-Control taken from $CACHE.
cat > "$BIN/curl" <<'EOF2'
#!/bin/bash
out=/dev/null
head=/dev/null
while [ $# -gt 1 ]; do
    [ "$1" = -o ] && out="$2"
    [ "$1" = -D ] && head="$2"
    shift
done
case "$1" in
    *'/?smoke='*) printf 'content-type: text/html\r\ncontent-security-policy: x\r\n' > "$head"
        echo '<script src="/assets/index-a.js"></script>' > "$out"; printf '200' ;;
    */assets/*) printf 'cache-control: %s\r\n' "$CACHE" > "$head"; printf '200' ;;
    *) printf '404' ;;
esac
EOF2
chmod +x "$BIN/curl"
shell_with_cache() {
    CACHE="$1" SMOKE_RETRY_SECONDS=0 run_smoke
}
export CACHE
for good in 'max-age=086400' 'max-age=0100000' 'max-age=000000000000000000000086400'; do
    echo "-- Cache-Control ${good} is a day or more, read as decimal"
    shell_with_cache "public, ${good}"
    assert_contains "the shell passes" "$OUT" "ok  shell:"
done
for short in 'max-age=08' 'max-age=086399' 'max-age=000' 'max-age=99999999999999999999' 'max-age=' 'max-age=-1'; do
    echo "-- Cache-Control ${short} still fails the shell probe"
    shell_with_cache "public, ${short}"
    assert_contains "the shell fails" "$OUT" "FAIL shell:"
done

# The seconds settings are read from the environment into $(( )), where 08 is an error. That once made the check
# send nothing and exit 0, or exit 1 ("release broken", which can roll a good release back).
cat > "$BIN/curl" <<'EOF2'
#!/bin/bash
echo "curl $*" >> "$CURL_LOG"
printf '000'
exit 7
EOF2
chmod +x "$BIN/curl"
export CURL_LOG="$LOG"

echo "-- SMOKE_RETRY_SECONDS=08 is eight seconds: the probes run"
: > "$LOG"
SMOKE_RETRY_SECONDS=08 SMOKE_RETRY_INTERVAL=8 run_smoke
assert_eq "exit 3 (no response)" 3 "$RC"
assert_file_has "a request was made" "$LOG" "/actuator/health/container"
assert_not_contains "no arithmetic error" "$OUT" "value too great"

echo "-- SMOKE_DEADLINE_SECONDS=09 is nine seconds: inconclusive, never 'release broken'"
: > "$LOG"
SMOKE_DEADLINE_SECONDS=09 run_smoke
assert_eq "exit 3" 3 "$RC"
assert_contains "says why" "$OUT" "of the 9s overall deadline"

for name in SMOKE_RETRY_SECONDS SMOKE_RETRY_INTERVAL SMOKE_DEADLINE_SECONDS; do
    for value in 99999999999999999999 text -1 1.5; do
        echo "-- ${name}=${value} is refused as misconfigured (4), with nothing sent"
        : > "$LOG"
        export "${name}=${value}"
        run_smoke
        unset "$name"
        assert_eq "exit 4" 4 "$RC"
        assert_contains "names the variable" "$OUT" "$name"
        assert_eq "curl was never called" "" "$(cat "$LOG")"
    done
    echo "-- ${name} empty means the default"
    export "${name}="
    SMOKE_DEADLINE_SECONDS="${SMOKE_DEADLINE_SECONDS:-5}" run_smoke
    unset "$name"
    assert_eq "exit 3, not refused" 3 "$RC"
done

echo "-- no probe ran, whatever the cause: never a pass"
# A clock that answers once and then badly, so every probe dies before it reports.
cat > "$BIN/date" <<'EOF2'
#!/bin/bash
if [ -e "$DATE_ONCE" ]; then echo 08; else : > "$DATE_ONCE"; echo 1800000000; fi
EOF2
chmod +x "$BIN/date"
export DATE_ONCE="${BIN}/date.once"
rm -f "$DATE_ONCE"
: > "$LOG"
run_smoke
assert_eq "exit 3" 3 "$RC"
assert_contains "says nothing was checked" "$OUT" "0 probes"
assert_contains "and why that is not a pass" "$OUT" "no probe ran"
assert_eq "curl was never called" "" "$(cat "$LOG")"
rm -f "$BIN/date"

finish_tests
