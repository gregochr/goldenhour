#!/bin/bash
# Tests for scripts/rollback.sh, the manual rollback, run from start to end against a stub `docker` (and a stub
# `sleep`, so the health wait takes no time). Nothing real is touched: every path is under a temporary directory.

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

# PG_DUMP_RC, RESTORE_RC, HEALTH_RC: exit codes of the stub's dump, restore and health check.
new_case() {
    CASE="$(mktemp -d)"
    CASES+=("$CASE")
    mkdir -p "$CASE/bin" "$CASE/compose" "$CASE/backups/pre-release"
    cat > "$CASE/bin/docker" <<'EOT'
#!/bin/bash
echo "docker $*" >> "$CALL_LOG"
case "$*" in
    "exec -i goldenhour-db psql -U goldenhour -d goldenhour -v ON_ERROR_STOP=1")
        cat > "$RESTORED_SQL"
        [[ -z "${KILL_DURING_RESTORE:-}" ]] || kill -TERM "$PPID"
        # psql prints the marker only if the COMMIT and the SELECT after it reached it (and LOSE_MARK drops it).
        if [[ "${RESTORE_RC:-0}" = 0 ]] && [[ -z "${LOSE_MARK:-}" ]] && grep -q "goldenhour-restore-committed" "$RESTORED_SQL"; then
            echo " goldenhour-restore-committed"
        fi
        exit "${RESTORE_RC:-0}" ;;
    *pg_dump*) echo "-- the current state"; exit "${PG_DUMP_RC:-0}" ;;
    *psql*)
        # After the restore, SCHEMA_AFTER is what the read returns; SCHEMA_RC makes it fail.
        if [[ -f "$RESTORED_SQL" ]]; then
            [[ -z "${KILL_IN_SCHEMA:-}" ]] || kill -TERM "$(cat "$KILL_IN_SCHEMA")"
            [[ "${SCHEMA_RC:-0}" = 0 ]] || exit "$SCHEMA_RC"
            [[ -z "${SCHEMA_ONCE:-}" ]] || [[ -e "$CALL_LOG.once" ]] || { touch "$CALL_LOG.once"; exit 2; }
            echo "${SCHEMA_AFTER-190}"
        else
            echo "195"
        fi ;;
    "compose stop"*) /bin/sleep "${STOP_DELAY:-0}"; exit "${STOP_RC:-0}" ;;
    *" up -d "*) exit "${UP_RC:-0}" ;;
    *actuator/health*) exit "${HEALTH_RC:-0}" ;;
esac
exit 0
EOT
    printf '#!/bin/bash\nexit 0\n' > "$CASE/bin/sleep"
    chmod +x "$CASE/bin/docker" "$CASE/bin/sleep"
    : > "$CASE/calls.log"
    export PATH="$CASE/bin:$ORIGINAL_PATH" CALL_LOG="$CASE/calls.log" RESTORED_SQL="$CASE/restored.sql"
    export BACKUP_DIR="$CASE/backups" COMPOSE_DIR="$CASE/compose"
    export PG_DUMP_RC=0 RESTORE_RC=0 HEALTH_RC=0 SCHEMA_RC=0 STOP_RC=0 UP_RC=0 KILL_DURING_RESTORE="" LOSE_MARK="" ACCEPT_SCHEMA="" SCHEMA_ONCE=""
    unset SCHEMA_AFTER
    R="$BACKUP_DIR/pre-release"
    PIN="$COMPOSE_DIR/docker-compose.override.yml"
}

seed_manifest() {
    printf '%s\n' '{' '  "releasing": "v9",' '  "taken_at": "2026-01-02T03:04:05Z",' '  "rollback_to": {' \
        '    "backend": "ghcr.io/x/backend@sha256:aaa",' '    "frontend": "ghcr.io/x/frontend@sha256:bbb",' \
        '    "schema_version": "190"' '  },' '  "dump": "goldenhour_pre-v9.sql.gz"' '}' > "$R/v9.json"
    echo "-- the pre-release state" | gzip > "$R/goldenhour_pre-v9.sql.gz"
}

# run_rollback CONFIRMATION [ARGS...]
run_rollback() {
    local answer="$1"
    shift
    OUT="$(printf '%s\n' "$answer" | bash "$SCRIPTS/rollback.sh" "$@" 2>&1)"
    RC=$?
}
safety_dumps() { find "$R" -name 'goldenhour_pre-rollback-v9-*' | wc -l | tr -d ' '; }

echo "-- no argument, nothing to roll back to"
new_case
run_rollback ""
assert_eq "exit 0" 0 "$RC"
assert_contains "says none" "$OUT" "(none"

echo "-- no argument lists the points"
new_case
seed_manifest
run_rollback ""
assert_eq "exit 0" 0 "$RC"
assert_contains "lists v9" "$OUT" "v9  (captured 2026-01-02T03:04:05Z, schema 190)"
assert_eq "docker not asked" "" "$(cat "$CALL_LOG")"

echo "-- an unknown version, a manifest without digests, a missing dump, a corrupt dump: all refuse"
new_case
run_rollback v9 v9
assert_eq "no manifest: exit 1" 1 "$RC"
seed_manifest
grep -v '"backend"' "$R/v9.json" > "$CASE/m" && cp "$CASE/m" "$R/v9.json"
run_rollback v9 v9
assert_eq "no digests: exit 1" 1 "$RC"
assert_contains "no digests: says so" "$OUT" "missing image digests"
seed_manifest
rm "$R/goldenhour_pre-v9.sql.gz"
run_rollback v9 v9
assert_eq "no dump: exit 1" 1 "$RC"
assert_contains "no dump: says so" "$OUT" "is missing"
echo "not gzip" > "$R/goldenhour_pre-v9.sql.gz"
run_rollback v9 v9
assert_eq "corrupt dump: exit 1" 1 "$RC"
assert_contains "corrupt dump: says so" "$OUT" "integrity check"
assert_eq "docker never asked" "" "$(cat "$CALL_LOG")"

echo "-- the wrong confirmation changes nothing"
new_case
seed_manifest
run_rollback "v*" v9
assert_eq "exit 0" 0 "$RC"
assert_contains "aborted" "$OUT" "Aborted. Nothing changed."
assert_not_contains "nothing stopped" "$(cat "$CALL_LOG")" "compose"
assert_eq "no safety dump" 0 "$(safety_dumps)"
assert_file_missing "no pin" "$PIN"

echo "-- the whole rollback, healthy"
new_case
seed_manifest
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_contains "complete" "$OUT" "ROLLBACK COMPLETE"
assert_eq "one safety dump" 1 "$(safety_dumps)"
# The restore itself, byte for byte: one transaction that replaces the schema, the dump, then COMMIT and the marker.
assert_eq "the restore stream" "BEGIN;
DROP SCHEMA public CASCADE;
CREATE SCHEMA public AUTHORIZATION pg_database_owner;
GRANT USAGE ON SCHEMA public TO PUBLIC;
COMMENT ON SCHEMA public IS 'standard public schema';
-- the pre-release state
COMMIT;
SELECT 'goldenhour-restore-committed';" "$(cat "$RESTORED_SQL")"
assert_not_contains "never --single-transaction" "$(cat "$CALL_LOG")" "single-transaction"
assert_file_missing "no marker after success" "$R/.rollback-in-progress"
assert_contains "stopped the app" "$(cat "$CALL_LOG")" "docker compose stop goldenhour-backend goldenhour-frontend"
assert_contains "started pinned" "$(cat "$CALL_LOG")" \
    "docker compose -f docker-compose.yml -f $PIN up -d --no-deps goldenhour-backend goldenhour-frontend"
assert_file_has "pin backend" "$PIN" "image: ghcr.io/x/backend@sha256:aaa"
assert_file_has "pin frontend" "$PIN" "image: ghcr.io/x/frontend@sha256:bbb"

echo "-- healthy never: the rollback is applied but the exit code says so"
new_case
seed_manifest
export HEALTH_RC=1
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_contains "not healthy" "$OUT" "BACKEND NOT HEALTHY"
assert_eq "asked 30 times" 30 "$(grep -c 'actuator/health' "$CALL_LOG")"
assert_file_exists "pin stays" "$PIN"

echo "-- a failed restore stops before pinning"
new_case
seed_manifest
export RESTORE_RC=3
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_contains "says unchanged" "$OUT" "the database is unchanged"
assert_file_missing "no pin" "$PIN"
assert_not_contains "nothing started" "$(cat "$CALL_LOG")" " up -d"

echo "-- a failed safety dump stops before anything is touched"
new_case
seed_manifest
export PG_DUMP_RC=1
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_not_contains "nothing stopped" "$(cat "$CALL_LOG")" "compose"
assert_not_contains "nothing restored" "$(cat "$CALL_LOG")" "ON_ERROR_STOP"

echo "-- the list goes on past a manifest with keys missing"
new_case
seed_manifest
echo '{"taken_at": "2026-01-01T00:00:00Z"}' > "$R/v1.json"
echo '{"rollback_to": {"schema_version": "7"}}' > "$R/v2.json"
echo 'not json' > "$R/v3.json"
run_rollback ""
assert_eq "exit 0" 0 "$RC"
assert_contains "no schema" "$OUT" "v1  (captured 2026-01-01T00:00:00Z, schema unknown)"
assert_contains "no time" "$OUT" "v2  (captured unknown, schema 7)"
assert_contains "neither" "$OUT" "v3  (captured unknown, schema unknown)"
assert_contains "the later one is listed too" "$OUT" "v9  (captured 2026-01-02T03:04:05Z, schema 190)"
assert_contains "usage" "$OUT" "Usage:"

echo "-- a manifest with no taken_at says unknown in the plan"
new_case
seed_manifest
grep -v '"taken_at"' "$R/v9.json" > "$CASE/m" && cp "$CASE/m" "$R/v9.json"
run_rollback nope v9
assert_contains "captured unknown" "$OUT" "Captured:          unknown"

# What every end after the containers stop must say.
never_start_advice() { assert_not_contains "$1: never advises a bare start" "$OUT" "docker compose start"; }

echo "-- the schema read fails after a successful restore: pinned, not started, and told"
new_case
seed_manifest
export SCHEMA_RC=2
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_file_has "pinned to the old backend" "$PIN" "image: ghcr.io/x/backend@sha256:aaa"
assert_not_contains "nothing started" "$(cat "$CALL_LOG")" " up -d"
assert_contains "database state" "$OUT" "Database: RESTORED"
assert_contains "site state" "$OUT" "Site:     DOWN"
assert_contains "says why" "$OUT" "could not be read"
assert_contains "next command" "$OUT" "$SCRIPTS/rollback.sh v9"
never_start_advice "read fails"

for found in 195 none ""; do
    echo "-- the restored schema is '$found', not 190: not started"
    new_case
    seed_manifest
    export SCHEMA_AFTER="$found"
    run_rollback v9 v9
    assert_eq "exit 1" 1 "$RC"
    assert_not_contains "nothing started" "$(cat "$CALL_LOG")" " up -d"
    assert_file_exists "pinned" "$PIN"
    assert_contains "site state" "$OUT" "Site:     DOWN"
    never_start_advice "schema '$found'"
done

for expected in unknown ""; do
    echo "-- the manifest's schema is '$expected' (not recorded): a successful read is enough, as before"
    new_case
    seed_manifest
    sed "s/\"schema_version\": \"190\"/\"schema_version\": \"$expected\"/" "$R/v9.json" > "$CASE/m"
    cp "$CASE/m" "$R/v9.json"
    export SCHEMA_AFTER=188
    run_rollback v9 v9
    assert_eq "exit 0" 0 "$RC"
    assert_contains "started" "$(cat "$CALL_LOG")" " up -d"
done

echo "-- stopping the containers fails"
new_case
seed_manifest
export STOP_RC=1
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_contains "database state" "$OUT" "Database: unchanged"
assert_contains "next command" "$OUT" "docker compose start goldenhour-backend goldenhour-frontend"
assert_not_contains "no restore" "$(cat "$CALL_LOG")" "ON_ERROR_STOP"

echo "-- a failed restore also says the site is down"
new_case
seed_manifest
export RESTORE_RC=3
run_rollback v9 v9
assert_contains "site state" "$OUT" "Site:     DOWN"
assert_eq "explained once" 1 "$(printf '%s\n' "$OUT" | grep -c 'Database:')"

echo "-- killed during the restore"
new_case
seed_manifest
export KILL_DURING_RESTORE=1
run_rollback v9 v9
assert_eq "not a success" 1 "$((RC != 0))"
assert_contains "database state" "$OUT" "Database: UNKNOWN"
assert_contains "next command" "$OUT" "$SCRIPTS/rollback.sh v9"
never_start_advice "killed"

echo "-- the pin cannot be written after the restore"
new_case
seed_manifest
mkdir "$PIN.partial"
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_file_missing "no pin" "$PIN"
assert_contains "database state" "$OUT" "Database: RESTORED"
assert_contains "warns against up" "$OUT" "NOT pinned"
assert_contains "next command" "$OUT" "$SCRIPTS/rollback.sh v9"
assert_not_contains "nothing started" "$(cat "$CALL_LOG")" " up -d"
never_start_advice "no pin"

echo "-- starting the old images fails"
new_case
seed_manifest
export UP_RC=1
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_contains "database state" "$OUT" "Database: RESTORED"
assert_contains "next command" "$OUT" \
    "cd $COMPOSE_DIR && docker compose up -d --no-deps goldenhour-backend goldenhour-frontend"
never_start_advice "up fails"

echo "-- a successful run prints no failure report"
new_case
seed_manifest
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_not_contains "no report" "$OUT" "DID NOT FINISH"

echo "-- the confirmation is compared as text, not as a pattern"
new_case
seed_manifest
mv "$R/v9.json" "$R/v9*.json"
run_rollback v9x 'v9*'
assert_eq "exit 0" 0 "$RC"
assert_contains "aborted" "$OUT" "Aborted. Nothing changed."
assert_not_contains "nothing stopped" "$(cat "$CALL_LOG")" "compose"

marker() { printf '%s' "$R/.rollback-in-progress"; }
report_file() { cat "$R/rollback-report-v9.txt" 2>/dev/null; }

echo "-- a gunzip that dies part way: COMMIT is never sent, the database is unchanged"
new_case
seed_manifest
cat > "$CASE/bin/gunzip" <<'EOT'
#!/bin/bash
echo "-- half of the dump"
exit 137
EOT
chmod +x "$CASE/bin/gunzip"
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_not_contains "no COMMIT sent" "$(cat "$RESTORED_SQL")" "COMMIT;"
assert_contains "proven unchanged" "$OUT" "Database: unchanged."
assert_contains "a first run may advise start" "$OUT" "docker compose start"
assert_file_missing "marker removed" "$(marker)"
assert_file_missing "no pin" "$PIN"

for how in 1 2 137; do
    echo "-- psql ends $how: unknown, never 'unchanged'"
    new_case
    seed_manifest
    export RESTORE_RC=$how
    run_rollback v9 v9
    assert_eq "exit 1" 1 "$RC"
    assert_contains "unknown" "$OUT" "Database: UNKNOWN"
    assert_not_contains "not claimed unchanged" "$OUT" "unchanged."
    never_start_advice "psql $how"
    assert_file_exists "marker stays" "$(marker)"
done

echo "-- psql ends 0 but never confirms the COMMIT: unknown, nothing pinned or started"
new_case
seed_manifest
export LOSE_MARK=1
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_contains "unknown" "$OUT" "Database: UNKNOWN"
assert_file_missing "no pin" "$PIN"
assert_not_contains "nothing started" "$(cat "$CALL_LOG")" " up -d"

echo "-- a second run after a restore never advises 'start', whatever fails"
for second in STOP_RC=1 RESTORE_RC=3; do
    for trace in marker pin; do
        new_case
        seed_manifest
        export SCHEMA_RC=2
        run_rollback v9 v9
        export SCHEMA_RC=0
        if [[ "$trace" = marker ]]; then rm -f "$PIN"; else rm -f "$(marker)"; fi
        rm -f "$RESTORED_SQL"
        export "${second?}"
        run_rollback v9 v9
        assert_eq "$second, $trace: exit 1" 1 "$RC"
        never_start_advice "$second, $trace"
        assert_contains "$second, $trace: run again" "$OUT" "$SCRIPTS/rollback.sh v9"
    done
done

echo "-- the undo keeps naming the state before the FIRST run"
new_case
seed_manifest
export SCHEMA_RC=2
run_rollback v9 v9
first="$(sed -n 2p "$(marker)")"
export SCHEMA_RC=0
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_eq "two safety dumps" 2 "$(safety_dumps)"
assert_contains "banner names the first" "$OUT" "back to the database saved in $first"
assert_file_has "undo file restores the first" "$R/undo-rollback-v9.sh" "$first"
assert_file_missing "marker removed" "$(marker)"
# And after a success, with only the pin left to remember it.
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_contains "third run still names the first" "$OUT" "back to the database saved in $first"

echo "-- the undo file: stop, the same restore, unpin, start"
: > "$CALL_LOG"
rm -f "$RESTORED_SQL"
UNDO_OUT="$(bash "$R/undo-rollback-v9.sh" 2>&1)"
assert_eq "exit 0" 0 "$?"
assert_contains "stops the app" "$(cat "$CALL_LOG")" "docker compose stop goldenhour-backend goldenhour-frontend"
assert_contains "replaces the schema" "$(cat "$RESTORED_SQL")" "DROP SCHEMA public CASCADE;"
assert_contains "restores the saved state" "$(cat "$RESTORED_SQL")" "-- the current state"
assert_contains "commits" "$(cat "$RESTORED_SQL")" "COMMIT;"
assert_contains "starts" "$(cat "$CALL_LOG")" "docker compose up -d --no-deps"
assert_file_missing "pin removed" "$PIN"
echo "-- a failed undo keeps the pin and starts nothing"
new_case
seed_manifest
run_rollback v9 v9
: > "$CALL_LOG"
export RESTORE_RC=3
UNDO_OUT="$(bash "$R/undo-rollback-v9.sh" 2>&1)"
assert_eq "exit 1" 1 "$?"
assert_contains "says so" "$UNDO_OUT" "UNDO FAILED"
assert_file_exists "pin kept" "$PIN"
assert_not_contains "nothing started" "$(cat "$CALL_LOG")" " up -d"

echo "-- killed during the schema read: the pin is on disk and is said to be"
new_case
seed_manifest
export KILL_IN_SCHEMA="$CASE/pid"
OUT="$(printf 'v9\n' | bash -c 'echo $$ > "$1"; exec bash "$2" v9' _ "$CASE/pid" "$SCRIPTS/rollback.sh" 2>&1)"
unset KILL_IN_SCHEMA
assert_file_exists "pinned" "$PIN"
assert_contains "says pinned" "$OUT" "Production is pinned"
assert_not_contains "not 'NOT pinned'" "$OUT" "NOT pinned"

echo "-- one failed schema read is retried"
new_case
seed_manifest
export SCHEMA_ONCE=1
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_contains "started" "$(cat "$CALL_LOG")" " up -d"

echo "-- a mismatch can be accepted, only by naming the version found"
new_case
seed_manifest
export SCHEMA_AFTER=195
run_rollback v9 v9
assert_contains "offers the way" "$OUT" "ACCEPT_SCHEMA=195 $SCRIPTS/rollback.sh v9"
for accept in 1 yes 190; do
    rm -f "$RESTORED_SQL"
    export ACCEPT_SCHEMA=$accept
    run_rollback v9 v9
    assert_eq "ACCEPT_SCHEMA=$accept: refused" 1 "$RC"
done
rm -f "$RESTORED_SQL"
export ACCEPT_SCHEMA=195
run_rollback v9 v9
assert_eq "accepted: exit 0" 0 "$RC"
assert_contains "started" "$(cat "$CALL_LOG")" " up -d"
new_case
seed_manifest
export SCHEMA_RC=2 ACCEPT_SCHEMA=190
run_rollback v9 v9
assert_eq "an unreadable schema cannot be accepted" 1 "$RC"

echo "-- a failed safety dump says so and leaves no file that looks like a dump"
new_case
seed_manifest
export PG_DUMP_RC=1
run_rollback v9 v9
assert_contains "says so" "$OUT" "safety dump of the current state failed"
assert_eq "no file left" 0 "$(safety_dumps)"

echo "-- the reports are also written beside the dumps"
new_case
seed_manifest
export SCHEMA_RC=2
run_rollback v9 v9
assert_contains "refusal in the file" "$(report_file)" "STOPPED BEFORE STARTING"
export SCHEMA_RC=0
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_contains "success in the file too" "$(report_file)" "ROLLBACK COMPLETE"
# The terminal is gone (stdout and stderr closed pipes): the report file still gets the story.
new_case
seed_manifest
export UP_RC=1
export STOP_DELAY=1
printf 'v9\n' | bash "$SCRIPTS/rollback.sh" v9 2>&1 | sed '/Stopping application/q' >/dev/null
unset STOP_DELAY
sleep_for=0
while [[ "$sleep_for" -lt 100 ]] && ! report_file | grep -q "Next:"; do /bin/sleep 0.1; sleep_for=$((sleep_for + 1)); done
assert_contains "report written with no terminal" "$(report_file)" "Production is pinned"

finish_tests
