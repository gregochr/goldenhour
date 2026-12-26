#!/bin/bash
# Tests for scripts/with-build-lock.py: one command at a time, exit codes and signals pass through, a
# busy machine is exit 75 with nothing run, and a broken lock never blocks a build.
# Processes are synchronised on marker files, never on fixed delays; every loop and sleep is bounded.
#
# The single-quoted bash -c programs are meant to expand in the child, not here.
# shellcheck disable=SC2016

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

WORK="$(mktemp -d)"
STARTED="${WORK}/started-pids"
: > "$STARTED"
cleanup() {
    local pid
    touch "$WORK/release"
    # Only processes this file started.
    while read -r pid; do
        kill "$pid" 2>/dev/null
    done < "$STARTED"
    rm -rf "$WORK"
}
trap cleanup EXIT

unset GOLDENHOUR_BUILD_LOCK_HELD
export GOLDENHOUR_BUILD_LOCK_DIR="$WORK/lock"
export WORK
LOCKER="$SCRIPTS/with-build-lock.py"

# Foreground calls only. A backgrounded function is a subshell, so $! would not be the wrapper:
# background wrappers are started with python3 directly.
lk() {
    python3 -I "$LOCKER" "$@"
}

# wait_for COMMAND...: poll until it succeeds, for at most 10 s.
wait_for() {
    local i=0
    until "$@" 2>/dev/null; do
        i=$((i + 1))
        [[ "$i" -lt 200 ]] || return 1
        sleep 0.05
    done
}

# Start a command that holds the lock until $WORK/release appears. Sets HOLDER.
start_holder() {
    rm -f "$WORK/release" "$WORK/holding"
    python3 -I "$LOCKER" bash -c 'touch "$WORK/holding"
        for _ in $(seq 400); do [ -e "$WORK/release" ] && exit 0; sleep 0.05; done' &
    HOLDER=$!
    echo "$HOLDER" >> "$STARTED"
    wait_for test -e "$WORK/holding" || bad "the holder never started"
}

stop_holder() {
    touch "$WORK/release"
    wait "$HOLDER"
}

# ── Exit codes, arguments, stdin ─────────────────────────────────────────────
lk true
assert_eq "success passes through" "0" "$?"
lk bash -c 'exit 7'
assert_eq "exit code passes through" "7" "$?"
OUT="$(lk printf '<%s>' 'a b' '--max-wait' '')"
assert_eq "arguments are passed untouched" "<a b><--max-wait><>" "$OUT"
OUT="$(echo from-stdin | lk cat)"
assert_eq "stdin and stdout pass through" "from-stdin" "$OUT"
lk "$WORK/no-such-command" 2>/dev/null
assert_eq "missing command: 127" "127" "$?"
: > "$WORK/not-executable"
lk "$WORK/not-executable" 2>/dev/null
assert_eq "command that is not executable: 126" "126" "$?"
lk 2>/dev/null
assert_eq "no command: usage error 2" "2" "$?"
lk --max-wait soon true 2>/dev/null
assert_eq "non-numeric --max-wait: usage error 2" "2" "$?"

# ── Busy ─────────────────────────────────────────────────────────────────────
start_holder
OUT="$(lk --max-wait 0 touch "$WORK/ran" 2>&1)"
assert_eq "busy, --max-wait 0: exit 75" "75" "$?"
assert_file_missing "busy: the command was not run" "$WORK/ran"
LAST="$(printf '%s\n' "$OUT" | tail -n 1)"
assert_contains "busy: the last line says it was not run" "$LAST" "exit 75: NOT RUN, machine busy"
assert_contains "busy: the last line says it is no verdict" "$LAST" "neither a pass nor a fail"
assert_contains "busy: names the holder" "$OUT" "pid ${HOLDER}, since "

OUT="$(lk --max-wait=1 touch "$WORK/ran" 2>&1)"
assert_eq "timeout: exit 75" "75" "$?"
assert_file_missing "timeout: the command was not run" "$WORK/ran"
assert_contains "timeout: says it is waiting at once" "$OUT" "waiting for the build lock, 0s so far"
assert_contains "timeout: an earlier waiter left the holder's details alone" "$OUT" "pid ${HOLDER}, since "
assert_contains "timeout: says how long it waited" "$OUT" "after waiting 1s"

# ── A waiter runs after the holder, not beside it ────────────────────────────
python3 -I "$LOCKER" --max-wait 20 touch "$WORK/ran" 2> "$WORK/waiter.err" &
WAITER=$!
echo "$WAITER" >> "$STARTED"
wait_for grep -q "waiting for the build lock" "$WORK/waiter.err"
assert_eq "waiter reports that it is waiting" "0" "$?"
sleep 0.5
assert_file_missing "waiter does not run while the lock is held" "$WORK/ran"
stop_holder
wait "$WAITER"
assert_eq "waiter succeeds once the holder exits" "0" "$?"
assert_file_exists "waiter ran its command" "$WORK/ran"
assert_file_has "waiter prints the time waited" "$WORK/waiter.err" "got the build lock after waiting"

# ── Nested calls ─────────────────────────────────────────────────────────────
lk --max-wait 0 python3 -I "$LOCKER" --max-wait 0 true
assert_eq "nested call runs straight through" "0" "$?"
start_holder
GOLDENHOUR_BUILD_LOCK_HELD=1 lk --max-wait 0 true
assert_eq "GOLDENHOUR_BUILD_LOCK_HELD=1 skips the lock" "0" "$?"
stop_holder

# ── Signals ──────────────────────────────────────────────────────────────────
# A shell's background job ignores SIGINT, so restore the defaults before starting the wrapper.
DEFAULTS='import os, signal, sys
for s in (signal.SIGINT, signal.SIGHUP, signal.SIGTERM):
    signal.signal(s, signal.SIG_DFL)
os.execv(sys.executable, [sys.executable, "-I"] + sys.argv[1:])'

for sig in TERM INT HUP; do
    rm -f "$WORK/holding"
    python3 -I -c "$DEFAULTS" "$LOCKER" python3 -I -c '
import os, signal, sys, time
signal.signal(getattr(signal, "SIG" + sys.argv[1]), lambda *a: sys.exit(42))
open(os.environ["WORK"] + "/holding", "w").close()
time.sleep(20)' "$sig" &
    PID=$!
    echo "$PID" >> "$STARTED"
    wait_for test -e "$WORK/holding"
    kill -s "$sig" "$PID"
    wait "$PID"
    assert_eq "SIG${sig} is forwarded and the child's code returned" "42" "$?"
done

rm -f "$WORK/holding"
python3 -I -c "$DEFAULTS" "$LOCKER" bash -c 'touch "$WORK/holding"; exec sleep 20' &
PID=$!
echo "$PID" >> "$STARTED"
wait_for test -e "$WORK/holding"
kill -TERM "$PID"
wait "$PID"
assert_eq "child killed by a signal: 128+n" "143" "$?"
lk --max-wait 0 true
assert_eq "lock is free after a signalled run" "0" "$?"

# ── A killed wrapper: the orphaned build keeps the lock until it ends ────────
rm -f "$WORK/orphan.pid"
python3 -I "$LOCKER" bash -c 'echo "$PPID" > "$WORK/orphan.ppid"; echo $$ > "$WORK/orphan.tmp"
    mv "$WORK/orphan.tmp" "$WORK/orphan.pid"; exec sleep 20' &
PID=$!
echo "$PID" >> "$STARTED"
wait_for test -s "$WORK/orphan.pid"
ORPHAN="$(cat "$WORK/orphan.pid")"
echo "$ORPHAN" >> "$STARTED"
assert_eq "the pid about to be killed is the wrapper" "$(cat "$WORK/orphan.ppid")" "$PID"
# The group's stderr is dropped to hide bash's "Killed" job notice.
{
    kill -KILL "$PID"
    wait "$PID"
} 2>/dev/null
lk --max-wait 0 true 2>/dev/null
assert_eq "wrapper SIGKILLed: the orphaned build still holds the lock" "75" "$?"
kill "$ORPHAN"
lk --max-wait 10 true 2>/dev/null
assert_eq "lock is free once every holder is dead" "0" "$?"

# ── A process left behind by a finished build does not keep the lock ─────────
lk bash -c 'sleep 20 </dev/null >/dev/null 2>&1 & echo $! > "$WORK/daemon.pid"'
DAEMON="$(cat "$WORK/daemon.pid")"
echo "$DAEMON" >> "$STARTED"
lk --max-wait 0 true
assert_eq "left-behind process: the lock is free" "0" "$?"
kill -0 "$DAEMON" 2>/dev/null
assert_eq "left-behind process: it was still running then" "0" "$?"
kill "$DAEMON"

# ── Fail open ────────────────────────────────────────────────────────────────
: > "$WORK/a-file"
OUT="$(GOLDENHOUR_BUILD_LOCK_DIR="$WORK/a-file/sub" lk bash -c 'echo built; exit 5' 2>&1)"
assert_eq "no lock directory: the command's code" "5" "$?"
assert_contains "no lock directory: the command ran" "$OUT" "built"
assert_contains "no lock directory: warns" "$OUT" "running without it"

mkdir -p "$WORK/bad/build.lock"
OUT="$(GOLDENHOUR_BUILD_LOCK_DIR="$WORK/bad" lk echo built 2>&1)"
assert_eq "lock file cannot be opened: runs" "0" "$?"
assert_contains "lock file cannot be opened: warns" "$OUT" "running without it"

# flock failing for a reason other than "busy" (no locks on this filesystem) must not read as busy.
OUT="$(python3 -I -c '
import errno, fcntl, runpy, sys
def broken(*args):
    raise OSError(errno.ENOLCK, "no locks available")
fcntl.flock = broken
sys.argv = [sys.argv[1], "--max-wait", "0", "echo", "built"]
runpy.run_path(sys.argv[0], run_name="__main__")' "$LOCKER" 2>&1)"
assert_eq "flock unsupported: runs" "0" "$?"
assert_contains "flock unsupported: the command ran" "$OUT" "built"
assert_contains "flock unsupported: warns" "$OUT" "running without it"

finish_tests
