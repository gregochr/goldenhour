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

# A healthy stack: each probe answers as it should, except health, which answers $HEALTH_CODE.
cat > "$BIN/curl" <<'EOF2'
#!/bin/bash
echo "curl $*" >> "$CURL_LOG"
out=/dev/null
head=/dev/null
while [ $# -gt 1 ]; do
    [ "$1" = -o ] && out="$2"
    [ "$1" = -D ] && head="$2"
    shift
done
case "$1" in
    *'/?smoke='*) printf 'content-type: text/html\r\ncontent-security-policy: x\r\n' > "$head"
        echo '<script src="/assets/index-a.js"></script>' > "$out"; printf '%s' "${ROOT_CODE:-200}" ;;
    */assets/*) printf 'cache-control: immutable\r\n' > "$head"; printf '200' ;;
    */actuator/health*) echo '{"status":"UP"}' > "$out"; [ -z "${CLOCK_BREAKS:-}" ] || : > "$CLOCK_BREAKS"
        printf '%s' "${HEALTH_CODE:-200}" ;;
    */api/briefing) printf '%s' "${AUTH_CODE:-401}" ;;
    *) printf '404' ;;
esac
EOF2
chmod +x "$BIN/curl"
: > "$LOG"
echo "-- the healthy stack these cases start from passes"
run_smoke
assert_eq "exit 0" 0 "$RC"

# A clock that does not answer in digits. $(( )) on a word ends the run with 1, "release broken".
cat > "$BIN/date" <<'EOF2'
#!/bin/bash
if [ -n "${CLOCK_BAD:-}" ] || [ -e "${CLOCK_BREAKS:-/nowhere}" ]; then printf '%s' "${CLOCK_SAYS-soon}"; else /bin/date "$@"; fi
EOF2
chmod +x "$BIN/date"
for says in soon '' '12 30' -5; do
    echo "-- a clock that answers '${says}' from the start: inconclusive (3), nothing sent"
    : > "$LOG"
    CLOCK_BAD=1 CLOCK_SAYS="$says" run_smoke
    assert_eq "exit 3" 3 "$RC"
    assert_contains "says why" "$OUT" "could not read the clock"
    assert_eq "curl was never called" "" "$(cat "$LOG")"
done
export CLOCK_BREAKS="${BIN}/clock.breaks"
echo "-- a clock that stops answering part way: inconclusive (3), never 'release broken'"
rm -f "$CLOCK_BREAKS"
SMOKE_RETRY_SECONDS=30 HEALTH_CODE=503 run_smoke
assert_eq "exit 3" 3 "$RC"
assert_contains "says why" "$OUT" "could not read the clock"
echo "-- ...but a break already seen is not hidden by it"
rm -f "$CLOCK_BREAKS"
SMOKE_RETRY_SECONDS=0 ROOT_CODE=500 run_smoke
assert_eq "exit 1" 1 "$RC"
assert_contains "the clock is still reported" "$OUT" "could not read the clock"
rm -f "$BIN/date" "$CLOCK_BREAKS"
unset CLOCK_BREAKS

# A probe that dies without reporting. Nothing known causes this once the clock and the settings are guarded, so it
# is forced: a sleep that is an arithmetic error throws the shell out of run_probe, as a bad clock once did.
# This sleep dies the first time only (per marker file $SLEPT), so backend health dies and the probes after it run.
printf 'sleep() { [ -e "$SLEPT" ] && return 0; : > "$SLEPT"; : $((08)); }\n' > "$BIN/dies.sh"
echo "-- one probe dies silently and the rest pass: inconclusive (3), not a pass"
SLEPT="$BIN/slept.1" BASH_ENV="$BIN/dies.sh" SMOKE_RETRY_SECONDS=3 HEALTH_CODE=503 run_smoke
assert_eq "exit 3" 3 "$RC"
assert_contains "says how many" "$OUT" "1 probe(s) did not report"
echo "-- ...but a release break that was reported still wins"
SLEPT="$BIN/slept.2" BASH_ENV="$BIN/dies.sh" SMOKE_RETRY_SECONDS=3 HEALTH_CODE=503 AUTH_CODE=200 run_smoke
assert_eq "exit 1" 1 "$RC"

# A probe that reports without sending anything (the running build, when its tag cannot be resolved) is not a check.
cat > "$BIN/only-skip.sh" <<'EOF2'
# extdebug is switched on inside the trap: set at start-up it makes bash look for its debugger instead.
trap 'shopt -s extdebug; [[ $BASH_COMMAND != run_probe\ \"shell* && $BASH_COMMAND != run_probe\ \"backend* && $BASH_COMMAND != run_probe\ \"auth* ]]' DEBUG
EOF2
printf '#!/bin/bash\nexit 1\n' > "$BIN/git"
chmod +x "$BIN/git"
echo "-- only a skipped probe reported and no request was sent: not a pass"
: > "$LOG"
BASH_ENV="$BIN/only-skip.sh" RELEASE_VERSION=v0.0.0 run_smoke
assert_eq "curl was never called" "" "$(cat "$LOG")"
assert_eq "exit 3" 3 "$RC"
assert_contains "says why" "$OUT" "no request was sent"
rm -f "$BIN/git"

echo "-- the unset-password refusal still reports as misconfigured (4), not as a missing report"
SMOKE_LOGIN_REQUIRED=true run_smoke
assert_eq "exit 4" 4 "$RC"

echo "-- every probe dies: no probe ran, never a pass"
cat > "$BIN/curl" <<'EOF2'
#!/bin/bash
printf '000'
exit 7
EOF2
printf 'sleep() { : $((08)); }\n' > "$BIN/dies-always.sh"
BASH_ENV="$BIN/dies-always.sh" SMOKE_RETRY_SECONDS=30 run_smoke
assert_eq "exit 3" 3 "$RC"
assert_contains "says nothing was checked" "$OUT" "0 probes"
assert_contains "and why that is not a pass" "$OUT" "no probe ran"

# The cache-buster must differ on every attempt, or a retry can be answered from a cache of the failed one. This clock
# only moves when something sleeps, so a time read before the sleep is the previous attempt's time.
cat > "$BIN/curl" <<'EOF2'
#!/bin/bash
echo "curl $*" >> "$CURL_LOG"
printf '500'
EOF2
printf '#!/bin/bash\necho $(( 1000 + $(cat "%s/slept.total" 2>/dev/null || echo 0) ))\n' "$BIN" > "$BIN/date"
printf '#!/bin/bash\necho $(( $1 + $(cat "%s/slept.total" 2>/dev/null || echo 0) )) > "%s/slept.total"\n' \
    "$BIN" "$BIN" > "$BIN/sleep"
chmod +x "$BIN/curl" "$BIN/date" "$BIN/sleep"
echo "-- no two attempts at the shell share a URL"
: > "$LOG"
SMOKE_RETRY_SECONDS=3 SMOKE_RETRY_INTERVAL=1 SMOKE_DEADLINE_SECONDS=600 run_smoke
urls="$(grep -oE '[^ ]+/\?smoke=[^ ]+' "$LOG")"
assert_eq "four attempts" 4 "$(printf '%s\n' "$urls" | wc -l | tr -d ' ')"
assert_eq "no URL used twice" "" "$(printf '%s\n' "$urls" | sort | uniq -d)"

finish_tests
