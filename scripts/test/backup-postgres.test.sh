#!/bin/bash
# Tests for scripts/backup-postgres.sh, the nightly database backup on the production host.
#
# `docker` and `rsync` are stubs, so nothing real is ever dumped or copied. `date` is a stub that says whatever day
# the case wants (the weekday is worked out from that day by the real `date`). Every case has its own BACKUP_DIR.
#
# Cases marked KNOWN GAP record what the script does today, not what it should do. A fix will turn them red on
# purpose: change them together with the fix.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

CASES=()
cleanup_cases() {
    local d
    for d in "${CASES[@]}"; do rm -rf "$d"; done
}
trap cleanup_cases EXIT
ORIGINAL_PATH="$PATH"
REAL_DATE="$(command -v date)"
REAL_GZIP="$(command -v gzip)"
REAL_CP="$(command -v cp)"
export REAL_DATE REAL_GZIP REAL_CP

# 2026-11-02 is a Monday; 2026-11-01 a Sunday.
new_case() {
    CASE="$(mktemp -d)"
    CASES+=("$CASE")
    mkdir -p "$CASE/bin"
    cat > "$CASE/bin/docker" <<'EOT'
#!/bin/bash
echo "docker $*" >> "$CALL_LOG"
case "$1" in
    inspect)
        [ "${INSPECT_RC:-0}" -eq 0 ] || exit "$INSPECT_RC"
        echo "${RUNNING-true}" ;;
    exec)
        case "${DUMP_MODE:-good}" in
            good) printf -- '-- dump of %s\nCREATE TABLE t ();\n%s\n\n\\unrestrict k\n' "$FAKE_DATE" "$DONE" ;;
            cutoff) printf -- '-- dump of %s\nCREATE TABLE t ();\n' "$FAKE_DATE" ;;
            early) echo "$DONE"; seq 1 40 ;;
            empty) ;;
            partway) echo "-- half a du"; exit 1 ;;
            killed) echo "-- half a du"; kill -KILL "$PPID" ;;
        esac ;;
esac
exit 0
EOT
    cat > "$CASE/bin/date" <<'EOT'
#!/bin/bash
case "$*" in
    "+%Y-%m-%d") echo "$FAKE_DATE" ;;
    "-d "*" +%u") if [ -n "${FAKE_DOW+x}" ]; then printf '%s\n' "$FAKE_DOW"; else "$REAL_DATE" "$@"; fi ;;
    "+%u") echo "${NEXT_DAY_DOW:-$("$REAL_DATE" -d "$FAKE_DATE" +%u)}" ;;
    "+%Y-%m-%d %H:%M:%S") echo "$FAKE_DATE 02:00:00" ;;
    "-u +%Y-%m-%dT%H:%M:%SZ") echo "${FAKE_DATE}T02:00:00Z" ;;
    "-d "*" days ago +%Y-%m-%d") "$REAL_DATE" "$@" ;;
    *) echo "date stub: unexpected: $*" >&2; exit 64 ;;
esac
EOT
    cat > "$CASE/bin/rsync" <<'EOT'
#!/bin/bash
echo "rsync $*" >> "$CALL_LOG"
exit "${RSYNC_RC:-0}"
EOT
    chmod +x "$CASE/bin"/*
    : > "$CASE/calls.log"
    export DONE="-- PostgreSQL database dump complete"
    export PATH="$CASE/bin:$ORIGINAL_PATH"
    export CALL_LOG="$CASE/calls.log" BACKUP_DIR="$CASE/backups" FAKE_DATE=2026-11-02
    unset NEXT_DAY_DOW FAKE_DOW RUNNING INSPECT_RC DUMP_MODE RSYNC_RC OFFBOX_DEST PG_CONTAINER PG_DB PG_USER
    D="$BACKUP_DIR/daily"
    W="$BACKUP_DIR/weekly"
    MARK="$BACKUP_DIR/last-success"
}

# stub NAME BODY: an extra stub for this case (the body is written as given, so it is in single quotes)
stub() {
    printf '#!/bin/bash\n%s\n' "$2" > "$CASE/bin/$1"
    chmod +x "$CASE/bin/$1"
}

run_backup() {
    OUT="$(bash "$SCRIPTS/backup-postgres.sh" 2>"$CASE/err")"
    RC=$?
    ERR="$(cat "$CASE/err")"
}

listing() { (cd "$1" 2>/dev/null && find . -type f | sed 's|^\./||' | sort | tr '\n' ' '); }
dumps_taken() { grep -c 'pg_dump' "$CALL_LOG"; }

# seed DIR PREFIX DATE...: earlier backups
seed() {
    local dir="$1" prefix="$2" d
    shift 2
    mkdir -p "$dir"
    for d in "$@"; do printf 'old %s\n%s\n' "$d" "$DONE" | "$REAL_GZIP" > "$dir/${prefix}${d}.sql.gz"; done
}
first_line() { gunzip -c "$1" 2>/dev/null | head -n 1; }

# Ten older dailies and five older weeklies: more than is kept, so a prune that runs shows itself.
seed_old() {
    seed "$D" goldenhour_ 2026-10-{01,02,03,04,05,06,07,08,09,10}
    seed "$W" goldenhour_week_ 2026-09-{06,13,20,27} 2026-10-04
    echo "2026-10-10T02:00:00Z" > "$MARK"
}

# A failed run: non-zero, nothing new, nothing deleted, the last success still says what it said.
assert_failed_and_nothing_lost() {
    assert_eq "exit 1" 1 "$RC"
    assert_eq "no daily file added or removed" "$BEFORE_D" "$(listing "$D")"
    assert_eq "no weekly file added or removed" "$BEFORE_W" "$(listing "$W")"
    assert_eq "success marker not moved" "2026-10-10T02:00:00Z" "$(cat "$MARK")"
    assert_contains "the log has the reason" "$(cat "$BACKUP_DIR/backup.log")" "ERROR:"
}
snapshot() { BEFORE_D="$(listing "$D")"; BEFORE_W="$(listing "$W")"; }

echo "-- an ordinary weekday: one daily dump, marker, no weekly"
new_case
run_backup
assert_eq "exit 0" 0 "$RC"
assert_eq "nothing on stdout" "" "$OUT"
assert_eq "only today's daily" "goldenhour_2026-11-02.sql.gz " "$(listing "$D")"
assert_eq "no weekly" "" "$(listing "$W")"
assert_eq "the dump is what pg_dump wrote" \
    "-- dump of 2026-11-02 CREATE TABLE t (); -- PostgreSQL database dump complete  \\unrestrict k " \
    "$(gunzip -c "$D/goldenhour_2026-11-02.sql.gz" | tr '\n' ' ')"
assert_eq "marker" "2026-11-02T02:00:00Z" "$(cat "$MARK")"
assert_file_has "asks whether the container runs" "$CALL_LOG" \
    "docker inspect goldenhour-db --format={{.State.Running}}"
assert_file_has "dumps with these options" "$CALL_LOG" \
    "docker exec goldenhour-db pg_dump -U goldenhour -d goldenhour --clean --if-exists --no-owner --no-privileges"
assert_contains "warns there is no second copy" "$ERR" "OFFBOX_DEST is not set"
assert_contains "summary" "$ERR" "Backup job complete. Daily: 1 (keep 7), Weekly: 0 (keep 4)"
assert_file_has "logged" "$BACKUP_DIR/backup.log" "2026-11-02 02:00:00 Daily backup complete:"
assert_file_missing "rsync not used" "$BACKUP_DIR/offbox-status"
assert_file_lacks "no rsync" "$CALL_LOG" "rsync"

echo "-- a second run the same day keeps the first dump"
cp "$D/goldenhour_2026-11-02.sql.gz" "$CASE/first"
run_backup
assert_eq "exit 0" 0 "$RC"
assert_eq "no second dump" 1 "$(dumps_taken)"
assert_eq "file untouched" 0 "$(cmp -s "$CASE/first" "$D/goldenhour_2026-11-02.sql.gz"; echo $?)"
assert_contains "says so" "$ERR" "already exists"

echo "-- the container, database and user can be named"
new_case
export PG_CONTAINER=other-db PG_DB=otherdb PG_USER=someone
run_backup
assert_file_has "used" "$CALL_LOG" "docker exec other-db pg_dump -U someone -d otherdb "

echo "-- with no BACKUP_DIR it goes under HOME"
new_case
unset BACKUP_DIR
HOME="$CASE/home" run_backup
assert_eq "exit 0" 0 "$RC"
assert_file_exists "there" "$CASE/home/goldenhour-backups/daily/goldenhour_2026-11-02.sql.gz"

echo "-- a target folder that does not exist yet is made"
new_case
export BACKUP_DIR="$CASE/not/there/yet"
run_backup
assert_eq "exit 0" 0 "$RC"
assert_file_exists "dump" "$BACKUP_DIR/daily/goldenhour_2026-11-02.sql.gz"

echo "-- a target folder that cannot be made: fails before any dump"
new_case
echo "a file" > "$BACKUP_DIR"
run_backup
assert_eq "not zero" 1 "$((RC != 0))"
assert_eq "no dump" 0 "$(dumps_taken)"

# --- Days ------------------------------------------------------------------------------------------------------
# day DATE WEEKLY?: the weekly copy is made on Sundays and on no other day
day() {
    new_case
    export FAKE_DATE="$1"
    run_backup
    assert_eq "$1: exit 0" 0 "$RC"
    assert_file_exists "$1: daily" "$D/goldenhour_$1.sql.gz"
    if [[ "$2" = weekly ]]; then
        assert_eq "$1: a Sunday, so a weekly equal to the daily" 0 \
            "$(cmp -s "$D/goldenhour_$1.sql.gz" "$W/goldenhour_week_$1.sql.gz"; echo $?)"
    else
        assert_eq "$1: not a Sunday, no weekly" "" "$(listing "$W")"
    fi
}
echo "-- odd dates and week ends"
day 2026-11-01 weekly   # Sunday the 1st
day 2026-11-08 weekly   # Sunday the 08th
day 2026-08-09 weekly   # Sunday the 09th
day 2026-09-08 daily    # Tuesday the 08th
day 2026-12-09 daily    # Wednesday the 09th
day 2026-12-26 daily    # Saturday
day 2026-12-27 weekly   # Sunday
day 2026-12-28 daily    # Monday
day 2026-12-31 daily    # Thursday, year end
day 2027-01-01 daily
day 2027-01-03 weekly   # the first Sunday of the year

# Asked a second time, the clock may already be on the next day.
echo "-- a run that crosses midnight takes its weekday from the date it started with"
new_case
export FAKE_DATE=2026-10-31 NEXT_DAY_DOW=7
run_backup
assert_eq "exit 0" 0 "$RC"
assert_eq "Saturday's run makes no weekly" "" "$(listing "$W")"

echo "-- a weekly that already exists is left alone"
new_case
export FAKE_DATE=2026-11-01
seed "$W" goldenhour_week_ 2026-11-01
run_backup
assert_eq "exit 0" 0 "$RC"
assert_eq "untouched" "old 2026-11-01" "$(first_line "$W/goldenhour_week_2026-11-01.sql.gz")"

# A weekday answer that is not a number must never end the run, or run anything.
for dow in '' soon 08 09 "a[\$(touch PWNED)]"; do
    echo "-- the weekday reads '${dow}': no weekly, the backup still completes"
    new_case
    export FAKE_DOW="$dow"
    cd "$CASE" || exit 1
    run_backup
    cd "$HERE" || exit 1
    assert_eq "exit 0" 0 "$RC"
    assert_eq "no weekly" "" "$(listing "$W")"
    assert_file_exists "marker" "$MARK"
    assert_file_missing "nothing in it was run" "$CASE/PWNED"
    assert_not_contains "no arithmetic on it" "$ERR" "value too great"
    assert_not_contains "no arithmetic on it (2)" "$ERR" "unbound variable"
done

# --- Failures --------------------------------------------------------------------------------------------------
echo "-- docker is not installed"
new_case
seed_old
snapshot
mkdir "$CASE/nodocker"
for tool in bash cat mkdir tee find wc tr sort head rm du cut gzip mv cp; do
    ln -s "$(command -v "$tool")" "$CASE/nodocker/$tool"
done
ln -s "$CASE/bin/date" "$CASE/nodocker/date"
PATH="$CASE/nodocker" run_backup
assert_failed_and_nothing_lost
assert_contains "says what is missing" "$ERR" "docker not found on PATH"

for state in false untrue ""; do
    echo "-- the container answers running='${state}'"
    new_case
    seed_old
    snapshot
    export RUNNING="$state"
    run_backup
    assert_failed_and_nothing_lost
    assert_contains "says so" "$ERR" "Container goldenhour-db is not running here"
    assert_eq "no dump" 0 "$(dumps_taken)"
done

echo "-- there is no such container"
new_case
seed_old
snapshot
export INSPECT_RC=1
run_backup
assert_failed_and_nothing_lost
assert_contains "says so" "$ERR" "is not running here"

# Sundays, so that a weekly copy after a failure would show.
echo "-- pg_dump fails part way: no file, nothing pruned"
new_case
seed_old
snapshot
export FAKE_DATE=2026-11-01 DUMP_MODE=partway
run_backup
assert_failed_and_nothing_lost
assert_contains "says so" "$ERR" "pg_dump failed"

echo "-- gzip fails while compressing (a full disk)"
new_case
seed_old
snapshot
export FAKE_DATE=2026-11-01
# shellcheck disable=SC2016
stub gzip '[ "${1:-}" = -t ] && exec "$REAL_GZIP" "$@"; head -c 5; exit 1'
run_backup
assert_failed_and_nothing_lost

echo "-- the finished file does not pass the gzip check"
new_case
seed_old
snapshot
export FAKE_DATE=2026-11-01
# shellcheck disable=SC2016
stub gzip '[ "${1:-}" = -t ] && exit 1; exec "$REAL_GZIP" "$@"'
run_backup
assert_failed_and_nothing_lost
assert_contains "says so" "$ERR" "integrity check"

echo "-- the run is killed during the dump: only a .partial is left, and it is not taken for a backup"
new_case
seed_old
export DUMP_MODE=killed
run_backup
assert_eq "not zero" 1 "$((RC != 0))"
assert_file_missing "no file under the real name" "$D/goldenhour_2026-11-02.sql.gz"
assert_file_exists "a partial is left" "$D/goldenhour_2026-11-02.sql.gz.partial"
export DUMP_MODE=good
run_backup
assert_eq "the next run succeeds" 0 "$RC"
assert_eq "and dumps again" 2 "$(dumps_taken)"
assert_file_missing "partial gone" "$D/goldenhour_2026-11-02.sql.gz.partial"
assert_contains "whole file" "$(gunzip -c "$D/goldenhour_2026-11-02.sql.gz")" "database dump complete"

# Two runs at once would share one .partial and could leave a broken file under the real name with exit 0.
echo "-- a second run while one is still dumping is turned away, and the first is not harmed"
new_case
seed_old
# The stub waits, part way through its dump, until the test lets it go.
# shellcheck disable=SC2016
stub docker 'if [ "$1" = inspect ]; then echo true; exit 0; fi
echo "docker $*" >> "$CALL_LOG"; echo "-- first half"
i=0; while [ ! -e "$CALL_LOG.go" ] && [ "$i" -lt 200 ]; do sleep 0.05; i=$((i + 1)); done
echo "$DONE"'
bash "$SCRIPTS/backup-postgres.sh" >/dev/null 2>&1 &
first=$!
i=0; while [[ ! -s "$CALL_LOG" ]] && [[ "$i" -lt 200 ]]; do sleep 0.05; i=$((i + 1)); done
snapshot
timeout 5 bash "$SCRIPTS/backup-postgres.sh" >/dev/null 2>"$CASE/err"
RC=$?
ERR="$(cat "$CASE/err")"
assert_eq "second: exit 1" 1 "$RC"
assert_contains "second: says why" "$ERR" "another backup is running"
assert_eq "second: touched no file" "$BEFORE_D" "$(listing "$D")"
assert_eq "second: took no dump" 1 "$(dumps_taken)"
: > "$CALL_LOG.go"
wait "$first"
assert_eq "first: exit 0" 0 "$?"
assert_eq "first: its dump is whole" "-- first half -- PostgreSQL database dump complete " \
    "$(gunzip -c "$D/goldenhour_2026-11-02.sql.gz" | tr '\n' ' ')"
run_backup
assert_eq "and afterwards a run is allowed again" 0 "$RC"

# pg_dump can report success for a dump that did not reach its end. Its last-but-one line says whether it did.
for mode in empty cutoff early; do
    echo "-- pg_dump reports success but the dump is '${mode}': refused, nothing pruned"
    new_case
    seed_old
    snapshot
    export FAKE_DATE=2026-11-01 DUMP_MODE="$mode"
    run_backup
    assert_failed_and_nothing_lost
    assert_contains "says so" "$ERR" "incomplete"
    assert_file_missing "no file under the real name" "$D/goldenhour_2026-11-01.sql.gz"
done

# A file already under today's name is only trusted if it is a whole dump.
for damage in empty garbage cutoff; do
    echo "-- today's file is already there but ${damage}: dumped again"
    new_case
    mkdir -p "$D"
    today="$D/goldenhour_2026-11-02.sql.gz"
    case "$damage" in
        empty) : > "$today" ;;
        garbage) echo "not gzip" > "$today" ;;
        cutoff) echo "CREATE TABLE t ();" | gzip > "$today" ;;
    esac
    run_backup
    assert_eq "exit 0" 0 "$RC"
    assert_eq "dumped" 1 "$(dumps_taken)"
    assert_contains "says why" "$ERR" "is incomplete — dumping again"
    assert_contains "now whole" "$(gunzip -c "$today")" "database dump complete"
done

echo "-- today's file is damaged and the new dump fails: exit 1, nothing pruned"
new_case
seed_old
echo "not gzip" > "$D/goldenhour_2026-11-02.sql.gz"
snapshot
export DUMP_MODE=partway
run_backup
assert_failed_and_nothing_lost

echo "-- a cut-off Sunday dump is not copied as the weekly"
new_case
export FAKE_DATE=2026-11-03
mkdir -p "$D"
echo "CREATE TABLE t ();" | gzip > "$D/goldenhour_2026-11-01.sql.gz"
run_backup
assert_eq "exit 0: today's own backup is good" 0 "$RC"
assert_eq "no weekly" "" "$(listing "$W")"
assert_contains "says why" "$ERR" "WARNING: no weekly copy — $D/goldenhour_2026-11-01.sql.gz is incomplete"

# Only this one script is copied to the host, so it carries its own copy of the rule.
echo "-- the completeness rule is the same as pre-release-backup.sh's"
rule() { grep '^dump_complete()' "$SCRIPTS/$1"; }
assert_eq "one definition" 1 "$(rule backup-postgres.sh | wc -l)"
assert_eq "identical" "$(rule pre-release-backup.sh)" "$(rule backup-postgres.sh)"

echo "-- a weekly copy that fails part way leaves nothing under the real name, and is redone"
new_case
seed_old
export FAKE_DATE=2026-11-01
# shellcheck disable=SC2016
stub cp 'case "$2" in */weekly/*) head -c 5 "$1" > "$2"; exit 1 ;; esac; exec "$REAL_CP" "$@"'
run_backup
assert_eq "exit 1" 1 "$RC"
assert_eq "marker not moved" "2026-10-10T02:00:00Z" "$(cat "$MARK")"
assert_file_missing "nothing under the real name" "$W/goldenhour_week_2026-11-01.sql.gz"
assert_file_missing "no partial left" "$W/goldenhour_week_2026-11-01.sql.gz.partial"
assert_contains "the log has the reason" "$ERR" "ERROR: weekly copy failed"
rm "$CASE/bin/cp"
run_backup
assert_eq "the next run succeeds" 0 "$RC"
assert_eq "and makes the weekly, whole" 0 \
    "$(cmp -s "$D/goldenhour_2026-11-01.sql.gz" "$W/goldenhour_week_2026-11-01.sql.gz"; echo $?)"

echo "-- the weekly cannot be moved into place: the partial goes, and the run says so"
new_case
export FAKE_DATE=2026-11-01
# shellcheck disable=SC2016
stub mv 'case "$2" in */weekly/*) exit 1 ;; esac; PATH="${PATH#*:}" exec mv "$@"'
run_backup
assert_eq "exit 1" 1 "$RC"
assert_eq "nothing left in weekly/" "" "$(listing "$W")"
assert_contains "says so" "$ERR" "ERROR: weekly copy failed"
assert_file_missing "no marker" "$MARK"

# A weekly copy that keeps failing must not stop the off-box copy or the pruning, or the disk fills with dailies.
echo "-- the weekly copy fails night after night: every night still copies off-box and prunes"
new_case
seed_old
export OFFBOX_DEST="someone@mac:backups/"
# shellcheck disable=SC2016
stub cp 'case "$2" in */weekly/*) exit 1 ;; esac; exec "$REAL_CP" "$@"'
for night in 01 02 03 04 05 06 07; do
    export FAKE_DATE="2026-11-$night"
    run_backup
    assert_eq "night $night: exit 1" 1 "$RC"
    assert_contains "night $night: says why" "$ERR" "ERROR: weekly copy failed"
done
assert_eq "copied off-box every night" 7 "$(grep -c '^rsync' "$CALL_LOG")"
assert_eq "off-box status is current" "ok 2026-11-07T02:00:00Z" "$(cat "$BACKUP_DIR/offbox-status")"
assert_eq "still seven dailies" 7 "$(find "$D" -type f | wc -l)"
assert_eq "weeklies pruned too" 4 "$(find "$W" -type f | wc -l)"
assert_eq "marker never moved" "2026-10-10T02:00:00Z" "$(cat "$MARK")"

# A nearly full disk, as a stub: nothing new can be written while 12 or more backups are on it. Pruning is what
# makes room again, so it has to run even on the night the weekly copy does not fit.
echo "-- a nearly full disk: the weekly does not fit, pruning makes room, a later night succeeds"
new_case
seed "$D" goldenhour_ 2026-10-{22,23,24,25,26,27}
seed "$W" goldenhour_week_ 2026-09-{06,13,20,27} 2026-10-{11,18}
echo "2026-10-10T02:00:00Z" > "$MARK"
# shellcheck disable=SC2016
full='[ "$(find "$BACKUP_DIR" -name "*.sql.gz*" -type f | wc -l)" -le 12 ]'
# shellcheck disable=SC2016
stub cp 'case "$2" in */weekly/*) '"$full"' || exit 1 ;; esac; exec "$REAL_CP" "$@"'
export FAKE_DATE=2026-11-01
run_backup
assert_eq "the night it does not fit: exit 1" 1 "$RC"
assert_eq "pruned to seven dailies" 7 "$(find "$D" -type f | wc -l)"
assert_eq "pruned to four weeklies" 4 "$(find "$W" -type f | wc -l)"
export FAKE_DATE=2026-11-02
run_backup
assert_eq "the next night: exit 0" 0 "$RC"
assert_file_exists "with the weekly" "$W/goldenhour_week_2026-11-01.sql.gz"
assert_eq "marker moved" "2026-11-02T02:00:00Z" "$(cat "$MARK")"

# A weekly that is missing is made later in the week from SUNDAY's dump, under Sunday's name.
# late DATE SUNDAY
late() {
    new_case
    export FAKE_DATE="$1"
    seed "$D" goldenhour_ "$2"
    run_backup
    assert_eq "$1: exit 0" 0 "$RC"
    assert_eq "$1: one weekly, named for $2" "goldenhour_week_$2.sql.gz " "$(listing "$W")"
    assert_eq "$1: it is Sunday's dump, not today's" "old $2" "$(first_line "$W/goldenhour_week_$2.sql.gz")"
}
echo "-- a missing weekly is made on a later day that week"
late 2026-11-02 2026-11-01   # Monday
late 2026-11-07 2026-11-01   # Saturday
late 2027-01-02 2026-12-27   # across the year end
TZ=Europe/London late 2027-03-29 2027-03-28   # the day after the clocks go forward
TZ=Europe/London late 2026-10-26 2026-10-25   # and back

echo "-- with no dump from Sunday, no weekly is invented"
new_case
export FAKE_DATE=2026-11-03
seed "$D" goldenhour_ 2026-10-31 2026-11-02
run_backup
assert_eq "exit 0" 0 "$RC"
assert_eq "no weekly" "" "$(listing "$W")"

# --- Pruning ---------------------------------------------------------------------------------------------------
echo "-- six older dailies and today's make seven: nothing is deleted"
new_case
seed "$D" goldenhour_ 2026-10-{01,02,03,04,05,06}
run_backup
assert_eq "all seven" 7 "$(find "$D" -type f | wc -l)"
assert_not_contains "nothing rotated" "$ERR" "Rotated"

echo "-- seven older and today's: exactly the oldest goes"
new_case
seed "$D" goldenhour_ 2026-10-{01,02,03,04,05,06,07}
run_backup
assert_eq "exit 0" 0 "$RC"
assert_eq "the newest seven" "$(printf 'goldenhour_%s.sql.gz ' 2026-10-{02,03,04,05,06,07} 2026-11-02)" "$(listing "$D")"
assert_contains "logged" "$ERR" "Rotated old backup: $D/goldenhour_2026-10-01.sql.gz"
assert_contains "summary" "$ERR" "Daily: 7 (keep 7)"

echo "-- across a year end, eleven days in: the newest seven and four weeks, and other files are not touched"
new_case
export FAKE_DATE=2027-01-03
seed "$D" goldenhour_ 2026-12-{24,25,26,27,28,29,30,31} 2027-01-{01,02}
seed "$W" goldenhour_week_ 2026-12-{06,13,20,27} 2026-11-29
mkdir -p "$BACKUP_DIR/pre-release"
for f in "$D/notes.txt" "$D/other_2000-01-01.sql.gz" \
    "$D/goldenhour_2000-01-01.sql" "$W/notes.txt" "$W/other_2000-01-01.sql.gz" \
    "$BACKUP_DIR/goldenhour_2000-01-01.sql.gz" "$BACKUP_DIR/pre-release/goldenhour_pre-v1.sql.gz"; do
    echo keep > "$f"
done
run_backup
assert_eq "exit 0" 0 "$RC"
assert_eq "daily" \
    "goldenhour_2000-01-01.sql $(printf 'goldenhour_%s.sql.gz ' \
        2026-12-{28,29,30,31} 2027-01-{01,02,03})notes.txt other_2000-01-01.sql.gz " "$(listing "$D")"
assert_eq "weekly" \
    "$(printf 'goldenhour_week_%s.sql.gz ' 2026-12-{13,20,27} 2027-01-03)notes.txt other_2000-01-01.sql.gz " \
    "$(listing "$W")"
assert_file_exists "a file beside the folders" "$BACKUP_DIR/goldenhour_2000-01-01.sql.gz"
assert_file_exists "a pre-release dump" "$BACKUP_DIR/pre-release/goldenhour_pre-v1.sql.gz"
assert_contains "summary" "$ERR" "Daily: 7 (keep 7), Weekly: 4 (keep 4)"

echo "-- only files named for a date are counted and pruned"
new_case
export FAKE_DATE=2026-11-01
seed "$D" goldenhour_ before-upgrade 2026-10-{01,02,03,04,05,06}
seed "$W" goldenhour_week_ before-upgrade 2026-09-{13,20,27}
seed "$D/archive" goldenhour_ 2020-01-01
run_backup
assert_eq "exit 0" 0 "$RC"
assert_not_contains "nothing rotated" "$ERR" "Rotated"
assert_file_exists "the hand-made daily stays" "$D/goldenhour_before-upgrade.sql.gz"
assert_file_exists "the hand-made weekly stays" "$W/goldenhour_week_before-upgrade.sql.gz"
assert_file_exists "the oldest real daily keeps its place" "$D/goldenhour_2026-10-01.sql.gz"
assert_file_exists "the oldest real weekly keeps its place" "$W/goldenhour_week_2026-09-13.sql.gz"
assert_file_exists "a file in a subfolder is not ours" "$D/archive/goldenhour_2020-01-01.sql.gz"
assert_contains "summary counts ours only" "$ERR" "Daily: 7 (keep 7), Weekly: 4 (keep 4)"

# Files dated in the future (a clock that was wrong) sort as the newest; the dump of this run must not make way.
echo "-- a prune that really runs beside a subfolder and a folder named like a backup"
new_case
seed "$D" goldenhour_ 2026-10-{01,02,03,04,05,06,07}
seed "$D/archive" goldenhour_ 2020-01-01
mkdir "$D/goldenhour_2000-01-01.sql.gz"
run_backup
assert_eq "exit 0" 0 "$RC"
assert_file_missing "the oldest daily went" "$D/goldenhour_2026-10-01.sql.gz"
assert_file_exists "and only that one" "$D/goldenhour_2026-10-02.sql.gz"
assert_file_exists "the subfolder's file stays" "$D/archive/goldenhour_2020-01-01.sql.gz"
assert_file_exists "the folder stays" "$D/goldenhour_2000-01-01.sql.gz"
assert_contains "the folder is not counted" "$ERR" "Daily: 7 (keep 7)"

echo "-- the dump made now is never pruned, however many are dated later"
new_case
export FAKE_DATE=2026-11-01
seed "$D" goldenhour_ 2030-01-{01,02,03,04,05,06,07,08}
seed "$W" goldenhour_week_ 2030-01-{06,13,20,27,28}
run_backup
assert_eq "exit 0" 0 "$RC"
assert_file_exists "today's daily" "$D/goldenhour_2026-11-01.sql.gz"
assert_file_exists "this week's weekly" "$W/goldenhour_week_2026-11-01.sql.gz"
assert_eq "still seven dailies" 7 "$(find "$D" -type f | wc -l)"
assert_eq "still four weeklies" 4 "$(find "$W" -type f | wc -l)"
assert_file_missing "the oldest of the others went" "$D/goldenhour_2030-01-01.sql.gz"

echo "-- nor is a dump that was already there and accepted"
run_backup
assert_eq "exit 0" 0 "$RC"
assert_file_exists "today's daily" "$D/goldenhour_2026-11-01.sql.gz"
assert_file_exists "this week's weekly" "$W/goldenhour_week_2026-11-01.sql.gz"

echo "-- partials left by earlier runs are removed, and only ours"
new_case
mkdir -p "$D" "$W" "$D/archive"
for f in "$D/goldenhour_2026-10-01.sql.gz.partial" "$W/goldenhour_week_2026-10-04.sql.gz.partial" \
    "$D/goldenhour_mine.sql.gz.partial" "$D/other.partial" "$D/archive/goldenhour_2026-10-01.sql.gz.partial"; do
    echo half > "$f"
done
run_backup
assert_eq "exit 0" 0 "$RC"
assert_file_missing "old daily partial" "$D/goldenhour_2026-10-01.sql.gz.partial"
assert_file_missing "old weekly partial" "$W/goldenhour_week_2026-10-04.sql.gz.partial"
assert_contains "logged" "$ERR" "Removed a partial file left by an earlier run: $D/goldenhour_2026-10-01.sql.gz.partial"
assert_file_exists "a hand-made one stays" "$D/goldenhour_mine.sql.gz.partial"
assert_file_exists "another's stays" "$D/other.partial"
assert_file_exists "one in a subfolder stays" "$D/archive/goldenhour_2026-10-01.sql.gz.partial"

# --- A full disk -----------------------------------------------------------------------------------------------
# /dev/full takes an open and refuses every write, as a full disk does.
echo "-- the log cannot be written: the off-box copy and the prune still happen"
new_case
seed_old
ln -s /dev/full "$BACKUP_DIR/backup.log"
export OFFBOX_DEST="someone@mac:backups/"
run_backup
assert_eq "exit 0" 0 "$RC"
assert_eq "copied off-box" 1 "$(grep -c '^rsync' "$CALL_LOG")"
assert_eq "pruned" 7 "$(find "$D" -type f | wc -l)"
assert_contains "still says it on stderr" "$ERR" "Backup job complete"

# The status of the off-box copy is written between the copy and the prune.
for rsync_rc in 0 12; do
    echo "-- the off-box status cannot be written (copy exit ${rsync_rc}): the prune still happens"
    new_case
    seed_old
    ln -s /dev/full "$BACKUP_DIR/offbox-status"
    export OFFBOX_DEST="someone@mac:backups/" RSYNC_RC="$rsync_rc"
    run_backup
    assert_eq "exit 0" 0 "$RC"
    assert_eq "pruned" 7 "$(find "$D" -type f | wc -l)"
    assert_contains "says so" "$ERR" "WARNING: could not write"
done

echo "-- the success marker cannot be written: that is a failure"
new_case
mkdir -p "$BACKUP_DIR"
ln -s /dev/full "$MARK"
run_backup
assert_eq "exit 1" 1 "$RC"

echo "-- the log cannot be written and pg_dump fails: still exit 1"
new_case
seed_old
ln -s /dev/full "$BACKUP_DIR/backup.log"
export DUMP_MODE=partway
run_backup
assert_eq "exit 1" 1 "$RC"
assert_contains "the reason is on stderr" "$ERR" "pg_dump failed"
assert_eq "marker not moved" "2026-10-10T02:00:00Z" "$(cat "$MARK")"

# --- Off-box copy ----------------------------------------------------------------------------------------------
echo "-- off-box copy works"
new_case
export OFFBOX_DEST="someone@mac:backups/"
run_backup
assert_eq "exit 0" 0 "$RC"
assert_file_has "rsync command" "$CALL_LOG" \
    "rsync -a -e ssh -o BatchMode=yes -o ConnectTimeout=15 $D/goldenhour_2026-11-02.sql.gz someone@mac:backups/"
assert_eq "status" "ok 2026-11-02T02:00:00Z" "$(cat "$BACKUP_DIR/offbox-status")"

echo "-- off-box copy fails: recorded, and the backup still counts"
export RSYNC_RC=12
run_backup
assert_eq "exit 0" 0 "$RC"
assert_eq "status" "failed 2026-11-02T02:00:00Z" "$(cat "$BACKUP_DIR/offbox-status")"
assert_contains "warns" "$ERR" "off-box copy to someone@mac:backups/ failed"
assert_file_exists "marker" "$MARK"

echo "-- off-box copy turned off again: the old status goes"
unset OFFBOX_DEST
run_backup
assert_file_missing "status removed" "$BACKUP_DIR/offbox-status"

finish_tests
