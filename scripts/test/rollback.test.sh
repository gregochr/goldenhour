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
[[ "$1" != compose ]] || echo "$PWD" >> "$CALL_LOG.cwd"
# The real client reads its input when it has one.
[[ -z "${COMPOSE_READS:-}" ]] || [[ "$1" != compose ]] || timeout 5 cat >/dev/null || exit 1
case "$*" in
    "exec -i goldenhour-db psql -U "*" -d goldenhour -v ON_ERROR_STOP=1")
        cat > "$RESTORED_SQL"
        [[ -z "${KILL_DURING_RESTORE:-}" ]] || kill -"${KILL_DURING_RESTORE/1/TERM}" "$PPID"
        [[ -z "${RESTORE_ERR:-}" ]] || echo "$RESTORE_ERR" >&2
        # psql prints the marker only if the COMMIT and the SELECT after it reached it (and LOSE_MARK drops it).
        if [[ "${RESTORE_RC:-0}" = 0 ]] && [[ -z "${LOSE_MARK:-}" ]] && grep -q "goldenhour-restore-committed" "$RESTORED_SQL"; then
            echo " goldenhour-restore-committed"
        fi
        exit "${RESTORE_RC:-0}" ;;
    *".Mounts"*) echo "${DB_DIR-/srv/pg}" ;;
    *State.StartedAt*)
        [[ ! -e "$CALL_LOG.int" ]] || { trap '' INT; kill -INT 0; }
        [[ -s "$STAMP_FILE" ]] || exit 1; cat "$STAMP_FILE" ;;
    *State.Running*goldenhour-frontend) [[ "$(cat "$APP_FILE")" != stopped ]] || { echo false; exit 0; }; echo "${FRONTEND_RUNNING-${RUNNING-true}}" ;;
    *State.Running*) [[ "$(cat "$APP_FILE")" != stopped ]] || { echo false; exit 0; }; echo "${RUNNING-true}" ;;
    "exec goldenhour-frontend nginx -t") [[ -z "${NGINX_BAD:-}" ]] || ! grep -q "$NGINX_BAD" "$COMPOSE_DIR/nginx.conf" || exit 1 ;;
    "compose "*" config -q") ! grep -q "UNREADABLE BY COMPOSE" "${@: -3:1}" || { echo "failed to read .env: line 1: unterminated quoted value hunter2secret" >&2; exit 15; } ;;
    "compose "*)
        if grep -qs "UNREADABLE BY COMPOSE" "$COMPOSE_DIR/docker-compose.yml"; then exit 15; fi ;;&
    *pg_dump*)
        [[ -z "${KILL_IN_DUMP:-}" ]] || kill -TERM "$PPID"
        [[ -z "${INT_IN_DUMP:-}" ]] || kill -INT 0
        [[ -z "${DUMP_ERR:-}" ]] || echo "$DUMP_ERR" >&2
        printf '%s\n' "-- the current state" "${DUMP_END--- PostgreSQL database dump complete}" '\unrestrict k'
        exit "${PG_DUMP_RC:-0}" ;;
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
    "compose start"*)
        [[ "${START_RC:-0}" = 0 ]] || exit "$START_RC"
        [[ "$(cat "$APP_FILE")" != stopped ]] || echo "id1 started-$RANDOM$RANDOM" > "$STAMP_FILE"
        echo running > "$APP_FILE" ;;
    "compose stop"*)
        if [[ -n "${STOP_LATE:-}" ]]; then
            if [[ ! -e "$CALL_LOG.late" ]]; then
                # The client dies; the daemon finishes the stop a moment later.
                touch "$CALL_LOG.late"
                ( /bin/sleep 1; echo stopped > "$APP_FILE" ) >/dev/null 2>&1 &
                kill -TERM "$PPID"
                exit 1
            fi
            /bin/sleep 2
        fi
        /bin/sleep "${STOP_DELAY:-0}"
        [[ "${STOP_RC:-0}" = 0 ]] || exit "$STOP_RC"
        echo stopped > "$APP_FILE" ;;
    *" up -d "*)
        if [[ -n "${INT_IN_UP:-}" ]]; then
            touch "$CALL_LOG.int"
            kill -INT 0
        fi
        [[ -z "${UP_RECREATES:-}" ]] || echo "id-new-$RANDOM$RANDOM 0001-01-01T00:00:00Z" > "$STAMP_FILE"
        [[ -z "${UP_STARTS:-}" ]] || echo "id-new-$RANDOM$RANDOM 2026-05-05T05:05:05Z" > "$STAMP_FILE"
        [[ "${UP_RC:-0}" = 0 ]] || exit "$UP_RC"
        echo "id-$RANDOM$RANDOM started-$RANDOM$RANDOM" > "$STAMP_FILE"
        echo running > "$APP_FILE" ;;
    *actuator/health*)
        [[ -z "${INT_IN_HEALTH:-}" ]] || kill -INT 0
        exit "${HEALTH_RC:-0}" ;;
esac
exit 0
EOT
    printf '#!/bin/bash\nexit 0\n' > "$CASE/bin/sleep"
    export DEPLOYED_IMAGES_LEDGER="$CASE/ledger.json"
    export APP_FILE="$CASE/app" STAMP_FILE="$CASE/stamp"
    echo running > "$APP_FILE"
    echo "id1 started-first" > "$STAMP_FILE"
    chmod +x "$CASE/bin/docker" "$CASE/bin/sleep"
    : > "$CASE/calls.log"
    export PATH="$CASE/bin:$ORIGINAL_PATH" CALL_LOG="$CASE/calls.log" RESTORED_SQL="$CASE/restored.sql"
    export BACKUP_DIR="$CASE/backups" COMPOSE_DIR="$CASE/compose"
    unset DUMP_END
    export PG_DUMP_RC=0 RESTORE_RC=0 HEALTH_RC=0 SCHEMA_RC=0 STOP_RC=0 UP_RC=0 KILL_DURING_RESTORE="" LOSE_MARK="" ACCEPT_SCHEMA="" SCHEMA_ONCE=""
    unset NGINX_BAD DB_DIR SCHEMA_AFTER RUNNING FRONTEND_RUNNING START_RC KILL_IN_DUMP DUMP_ERR INT_IN_DUMP INT_IN_HEALTH STOP_LATE UP_RECREATES UP_STARTS COMPOSE_READS INT_IN_UP
    R="$BACKUP_DIR/pre-release"
    PIN="$COMPOSE_DIR/docker-compose.override.yml"
}

seed_manifest() {
    printf '%s\n' '{' '  "releasing": "v9",' '  "taken_at": "2026-01-02T03:04:05Z",' '  "rollback_to": {' \
        '    "backend": "ghcr.io/x/backend@sha256:aaa",' '    "frontend": "ghcr.io/x/frontend@sha256:bbb",' \
        '    "schema_version": "190"' '  },' '  "dump": "goldenhour_pre-v9.sql.gz"' '}' > "$R/v9.json"
    printf '%s\n' "-- the pre-release state" "-- PostgreSQL database dump complete" '\unrestrict k' | gzip > "$R/goldenhour_pre-v9.sql.gz"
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
assert_contains "corrupt dump: says so" "$OUT" "damaged or incomplete"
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
assert_eq "the restore stream" "SET lock_timeout='60s';
BEGIN;
DROP SCHEMA public CASCADE;
CREATE SCHEMA public AUTHORIZATION pg_database_owner;
GRANT USAGE ON SCHEMA public TO PUBLIC;
COMMENT ON SCHEMA public IS 'standard public schema';
-- the pre-release state
-- PostgreSQL database dump complete
\\unrestrict k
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
assert_contains "says unchanged" "$OUT" "Database: unchanged"
assert_file_missing "no pin" "$PIN"
assert_not_contains "nothing started" "$(cat "$CALL_LOG")" " up -d"

echo "-- a failed safety dump touches no data and starts the application again"
new_case
seed_manifest
export PG_DUMP_RC=1
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_contains "started again" "$(cat "$CALL_LOG")" "docker compose start"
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
assert_contains "started them again" "$(cat "$CALL_LOG")" "docker compose start goldenhour-backend goldenhour-frontend"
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

# The second read of a dump (not the safety dump's .partial) is the restore's: cut that one.
cut_restore() {
    cat > "$CASE/bin/gunzip" <<'EOT'
#!/bin/bash
case "$*" in *.partial*) exec /bin/gunzip "$@" ;; esac
if [[ -e "$CALL_LOG.checked" ]]; then echo "-- half of the dump"; exit 137; fi
touch "$CALL_LOG.checked"
exec /bin/gunzip "$@"
EOT
    chmod +x "$CASE/bin/gunzip"
    rm -f "$CALL_LOG.checked"
}
marker() { printf '%s' "$R/.rollback-in-progress-v9"; }
report_file() { cat "$R/rollback-report-v9.txt" 2>/dev/null; }

echo "-- a gunzip that dies part way: COMMIT is never sent, the database is unchanged"
new_case
seed_manifest
cut_restore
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
        export "${second?}" RUNNING=false
        : > "$CALL_LOG"
        run_rollback v9 v9
        assert_not_contains "$second, $trace: nothing started" "$(cat "$CALL_LOG")" "compose start"
        assert_eq "$second, $trace: exit 1" 1 "$RC"
        never_start_advice "$second, $trace"
        # A pin and no unfinished run: a rollback completed, so 'up' starts the matching images.
        if [[ "$second $trace" = "RESTORE_RC=3 pin" ]]; then
            assert_contains "$second, $trace: up" "$OUT" "docker compose up -d --no-deps"
        else
            assert_contains "$second, $trace: run again" "$OUT" "$SCRIPTS/rollback.sh v9"
        fi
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
# After a run has FINISHED, a later run days afterwards undoes to what was there just before IT.
rm -f "$RESTORED_SQL"
sed -i.bak "s|^# State before the rollback of v9: .*|# State before the rollback of v9: $first|" "$PIN"
cp "$PIN" "$CASE/pin.before"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
third="$(sed -n "s|^# State before the rollback of v9: ||p" "$PIN")"
assert_eq "the undo now belongs to the newest safety dump" 1 "$([[ "$third" != "$first" ]] && echo 1 || echo 0)"
assert_contains "banner names it" "$OUT" "back to the database saved in $third"
assert_contains "and names the earlier one" "$OUT" "An older dump also exists: $first"
assert_file_has "undo file" "$R/undo-rollback-v9.sh" "$third"

# undo ANSWER: run the undo file, typing ANSWER.
undo() {
    rm -f "$RESTORED_SQL"
    : > "$CALL_LOG"
    : > "$CALL_LOG.cwd"
    OUT="$(printf '%s\n' "$1" | bash "$R/undo-rollback-v9.sh" 2>&1)"
    RC=$?
}
dumps() { find "$R" -name 'goldenhour_pre-rollback-v9-undo-*.sql.gz' | wc -l | tr -d ' '; }

echo "-- the undo asks first, and says what is lost"
new_case
seed_manifest
run_rollback v9 v9
saved="$(sed -n "s|^# State before the rollback of v9: ||p" "$PIN")"
undo no
assert_eq "exit 0" 0 "$RC"
assert_contains "says what is lost" "$OUT" "DATA LOSS"
assert_contains "aborted" "$OUT" "Aborted. Nothing changed."
assert_eq "only the schema was read" 0 "$(grep -c -E 'pg_dump|compose' "$CALL_LOG")"
assert_eq "no dump taken" 0 "$(dumps)"

echo "-- the undo: its own safety dump, the same restore, unpinned as before, started, from the compose directory"
undo v9
assert_eq "exit 0" 0 "$RC"
assert_contains "complete" "$OUT" "UNDO COMPLETE"
assert_eq "one safety dump of its own" 1 "$(dumps)"
assert_contains "names it" "$OUT" "The state this undo replaced is saved in $R/goldenhour_pre-rollback-v9-undo-"
assert_contains "restores the saved state" "$(cat "$RESTORED_SQL")" "-- the current state"
assert_contains "the same transaction" "$(cat "$RESTORED_SQL")" "DROP SCHEMA public CASCADE;"
assert_contains "commits" "$(cat "$RESTORED_SQL")" "COMMIT;"
assert_contains "stops the app" "$(cat "$CALL_LOG")" "docker compose stop goldenhour-backend goldenhour-frontend"
assert_contains "starts without a pin" "$(cat "$CALL_LOG")" "docker compose -f docker-compose.yml up -d --no-deps"
assert_eq "every compose call from the compose directory" "$COMPOSE_DIR" "$(sort -u "$CALL_LOG.cwd")"
assert_file_missing "pin removed" "$PIN"
assert_file_missing "no marker" "$(marker)"

echo "-- a cut stream during the undo commits nothing and keeps the pin"
new_case
seed_manifest
run_rollback v9 v9
cut_restore
undo v9
assert_eq "exit 1" 1 "$RC"
assert_not_contains "no COMMIT sent" "$(cat "$RESTORED_SQL")" "COMMIT;"
assert_contains "unchanged" "$OUT" "Database: unchanged by this run."
assert_contains "run it again" "$OUT" "bash $R/undo-rollback-v9.sh"
never_start_advice "cut undo"
assert_file_exists "pin kept" "$PIN"
assert_not_contains "nothing started" "$(cat "$CALL_LOG")" " up -d"

echo "-- the undo checks its dump BEFORE stopping anything"
for damage in missing truncated; do
    new_case
    seed_manifest
    run_rollback v9 v9
    saved="$(sed -n "s|^# State before the rollback of v9: ||p" "$PIN")"
    if [[ "$damage" = missing ]]; then rm "$saved"; else echo "-- cut short" | gzip > "$saved"; fi
    undo v9
    assert_eq "$damage: exit 1" 1 "$RC"
    assert_eq "$damage: docker not asked" "" "$(cat "$CALL_LOG")"
    assert_file_exists "$damage: pin kept" "$PIN"
done

echo "-- the undo puts back a pin that was there before (auto-rollback's, or an earlier rollback's)"
new_case
seed_manifest
printf '# Written by scripts/auto-rollback.sh (AUTOMATIC)\nservices: {}\n' > "$PIN"
cp "$PIN" "$CASE/auto.pin"
run_rollback v9 v9
undo v9
assert_eq "exit 0" 0 "$RC"
assert_eq "the earlier pin is back" 0 "$(cmp -s "$CASE/auto.pin" "$PIN"; echo $?)"
assert_contains "started with it" "$(cat "$CALL_LOG")" "-f $PIN up -d"

echo "-- after an AUTO-rollback's pin, a restore that fails gives the way to restart the pinned build"
for fail in RESTORE_RC=3 STOP_RC=1; do
    new_case
    seed_manifest
    printf '# Written by scripts/auto-rollback.sh (AUTOMATIC)\nservices: {}\n' > "$PIN"
    export "${fail?}"
    run_rollback v9 v9
    assert_eq "$fail: exit 1" 1 "$RC"
    if [[ "$fail" = STOP_RC=1 ]]; then
        assert_contains "$fail: the same containers started again" "$(cat "$CALL_LOG")" "docker compose start"
    else
        assert_contains "$fail: restart command" "$OUT" "cd $COMPOSE_DIR && docker compose up -d --no-deps"
    fi
    never_start_advice "$fail"
done

echo "-- a marker for ANOTHER version is a prior run too: no 'start', its dump not reused, and it is not lost"
new_case
seed_manifest
echo "-- old" | gzip > "$R/goldenhour_pre-rollback-v8-x.sql.gz"
printf 'v8\n%s\n-\n%s\n\n-\nready\n' "$R/goldenhour_pre-rollback-v8-x.sql.gz" "$(cat "$STAMP_FILE")" > "$R/.rollback-in-progress-v8"
export RESTORE_RC=3 RUNNING=false
run_rollback v9 v9
never_start_advice "v8 half done"
assert_contains "says an earlier run" "$OUT" "an earlier run may already have restored it"
assert_file_has "v8's marker survives" "$R/.rollback-in-progress-v8" "pre-rollback-v8"
assert_file_missing "this run restored nothing, so it leaves no marker" "$(marker)"
export RESTORE_RC=0
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_file_lacks "the other version's dump is not the undo" "$R/undo-rollback-v9.sh" "pre-rollback-v8"
assert_contains "but it is still named" "$OUT" "goldenhour_pre-rollback-v8-x.sql.gz"
assert_file_missing "a finished run supersedes it" "$R/.rollback-in-progress-v8"

echo "-- a marker naming a dump that is gone is not reused"
new_case
seed_manifest
printf 'v9\n%s\n-\n' "$R/gone.sql.gz" > "$(marker)"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_file_lacks "not named" "$R/undo-rollback-v9.sh" "gone.sql.gz"

echo "-- a dump cut short inside a valid gzip, or empty: refused before anything is stopped"
for content in "-- cut short" ""; do
    new_case
    seed_manifest
    printf '%s' "$content" | gzip > "$R/goldenhour_pre-v9.sql.gz"
    run_rollback v9 v9
    assert_eq "'$content': exit 1" 1 "$RC"
    assert_contains "'$content': says so" "$OUT" "damaged or incomplete"
    assert_eq "'$content': docker not asked" "" "$(cat "$CALL_LOG")"
done
new_case
seed_manifest
export DUMP_END="-- cut short"
run_rollback v9 v9
assert_eq "an incomplete safety dump: exit 1" 1 "$RC"
assert_contains "says so" "$OUT" "failed or is incomplete"
assert_not_contains "nothing restored" "$(cat "$CALL_LOG")" "ON_ERROR_STOP"
assert_eq "no file left" 0 "$(safety_dumps)"

echo "-- a lock timeout is named as the likely cause"
new_case
seed_manifest
export RESTORE_RC=3 RESTORE_ERR="ERROR:  canceling statement due to lock timeout"
run_rollback v9 v9
assert_contains "cause" "$OUT" "another session held a lock"
assert_contains "the error is shown on the terminal" "$OUT" "canceling statement due to lock timeout"
assert_not_contains "and kept out of the report" "$(report_file)" "canceling statement"
unset RESTORE_ERR

echo "-- the command log is private"
log_file="$(find "$R" -name 'rollback-v9-*.log' | head -1)"
assert_eq "mode 600" 600 "$(stat -c %a "$log_file")"

echo "-- the stopping stage offers no undo: nothing was restored"
new_case
seed_manifest
export STOP_RC=1
run_rollback v9 v9
assert_not_contains "no undo" "$OUT" "To undo"

echo "-- a dropped session (HUP) after the stop does not stop the run"
new_case
seed_manifest
export KILL_DURING_RESTORE=HUP
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_contains "finished" "$OUT" "ROLLBACK COMPLETE"
assert_contains "started" "$(cat "$CALL_LOG")" " up -d"
assert_contains "the report says where it was" "$(report_file)" "still running, stage: restoring"

echo "-- one run at a time: the second is refused before it dumps or stops anything"
new_case
seed_manifest
(
    exec 9>"$R/.rollback.lock"
    flock -n 9
    run_rollback v9 v9
    printf '%s\n%s\n' "$RC" "$OUT" > "$CASE/second"
)
assert_eq "exit 1" 1 "$(head -1 "$CASE/second")"
assert_contains "points at the report" "$(cat "$CASE/second")" "rollback-report"
assert_eq "docker only read the schema" 0 "$(grep -c -E 'pg_dump|compose' "$CALL_LOG")"
# The undo takes the same lock.
run_rollback v9 v9
: > "$CALL_LOG"
(
    exec 9>"$R/.rollback.lock"
    flock -n 9
    printf 'v9\n' | bash "$R/undo-rollback-v9.sh" > "$CASE/second" 2>&1
    echo "$?" >> "$CASE/second"
)
assert_contains "undo refused" "$(cat "$CASE/second")" "already running"
assert_eq "docker only read the schema" 0 "$(grep -c -E 'pg_dump|compose' "$CALL_LOG")"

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
assert_contains "offers the way" "$OUT" \
    "ACCEPT_SCHEMA=195 BACKUP_DIR=$BACKUP_DIR COMPOSE_DIR=$COMPOSE_DIR DEPLOYED_IMAGES_LEDGER=$DEPLOYED_IMAGES_LEDGER bash $SCRIPTS/rollback.sh v9"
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
assert_contains "report written with no terminal" "$(report_file)" "the image pin matches the database"

# pin_rolled_back: a finished rollback of v9, ready for an undo.
rolled_back() {
    new_case
    seed_manifest
    run_rollback v9 v9
}
log_calls() { cat "$CALL_LOG"; }
# order FIRST SECOND: the first call matching FIRST comes before the first matching SECOND.
order() { [[ "$(grep -n -m1 "$1" "$CALL_LOG" | cut -d: -f1)" -lt "$(grep -n -m1 "$2" "$CALL_LOG" | cut -d: -f1)" ]] && echo yes || echo no; }

echo "-- 1: the undo prints no command to reverse itself"
rolled_back
undo v9
assert_not_contains "no --undo command" "$OUT" "--undo"
assert_not_contains "no promise" "$OUT" "reversible"
assert_contains "says where the replaced state is" "$OUT" "The state this undo replaced is saved in"
assert_contains "and the way back" "$OUT" "Running the rollback again goes back to the older release."

echo "-- 2: an old undo is refused once the pin is gone or is not this version's"
for now in gone other auto; do
    rolled_back
    case $now in
        gone) rm "$PIN" ;;
        other) sed -i.bak '1s/release v9$/release v90/' "$PIN" ;;
        auto) echo '# Written by scripts/auto-rollback.sh (AUTOMATIC) for release v9' > "$PIN" ;;
    esac
    undo v9
    assert_eq "$now: exit 1" 1 "$RC"
    assert_contains "$now: says why" "$OUT" "UNDO REFUSED"
    assert_contains "$now: says nothing changed" "$OUT" "Nothing was stopped or changed"
    assert_eq "$now: docker not asked" "" "$(log_calls)"
done
echo "-- 2: the undo's plan shows the schema and release now"
rolled_back
echo '{"release": "v11", "containers": {}}' > "$DEPLOYED_IMAGES_LEDGER"
undo no
assert_contains "schema" "$OUT" "Schema now:        195"
assert_contains "release" "$OUT" "Last deployed:     v11"
assert_contains "data loss" "$OUT" "DATA LOSS"

echo "-- 3: the marker goes once 'up' has succeeded, healthy or not"
new_case
seed_manifest
export HEALTH_RC=1
run_rollback v9 v9
assert_file_missing "cleared although unhealthy" "$(marker)"
assert_contains "names this run's dump" "$OUT" "This run's safety dump: $R/goldenhour_pre-rollback-v9-"
assert_contains "in the report too" "$(report_file)" "This run's safety dump: $R/goldenhour_pre-rollback-v9-"
new_case
seed_manifest
export UP_RC=1
run_rollback v9 v9
assert_file_exists "kept when up failed" "$(marker)"
assert_contains "named on failure too" "$OUT" "This run's safety dump"
rolled_back
export HEALTH_RC=1
undo v9
assert_file_missing "undo clears its marker" "$(marker)"

echo "-- 4: TERM while the report is being written still explains on the terminal"
new_case
seed_manifest
cat > "$CASE/bin/date" <<'EOT'
#!/bin/bash
# Kill the script from inside note()'s redirected group, at the first note after the stage named in KILL_AFTER.
if [[ "$*" == *%H:%M:%SZ ]] && grep -q "stage: restoring" "$BACKUP_DIR/pre-release/rollback-report-v9.txt" 2>/dev/null && [[ ! -e "$CALL_LOG.killed" ]]; then
    touch "$CALL_LOG.killed"
    kill -TERM "$PPID"
fi
exec /bin/date "$@"
EOT
chmod +x "$CASE/bin/date"
run_rollback v9 v9
assert_eq "not a success" 1 "$((RC != 0))"
assert_contains "explained on the terminal" "$OUT" "DID NOT FINISH"

echo "-- 8: the application is stopped BEFORE the safety dump, and started again if the run ends before the restore"
new_case
seed_manifest
run_rollback v9 v9
assert_eq "stop then dump" yes "$(order 'compose stop' pg_dump)"
assert_contains "downtime in the plan" "$OUT" "The application is stopped first"
assert_not_contains "no lost window" "$OUT" "neither copy"
assert_contains "the plan names the configuration" "$OUT" "nginx.conf:"
assert_contains "data loss in the plan" "$OUT" "DATA LOSS"
for how in PG_DUMP_RC=1 KILL_IN_DUMP=1; do
    for mode in rollback undo; do
        if [[ "$mode" = undo ]]; then rolled_back; else new_case; seed_manifest; fi
        export "${how?}"
        if [[ "$mode" = undo ]]; then undo v9; else : > "$CALL_LOG"; run_rollback v9 v9; fi
        assert_eq "$mode $how: failed" 1 "$((RC != 0))"
        assert_contains "$mode $how: says nothing changed" "$OUT" "nothing was changed"
        assert_contains "$mode $how: started again" "$(log_calls)" "docker compose start goldenhour-backend goldenhour-frontend"
        assert_contains "$mode $how: says it came back" "$OUT" "started again and healthy"
        assert_not_contains "$mode $how: nothing restored" "$(log_calls)" "ON_ERROR_STOP"
        assert_eq "$mode $how: no partial left" "" "$(find "$R" -name '*.partial')"
    done
done
new_case
seed_manifest
export PG_DUMP_RC=1 START_RC=1
run_rollback v9 v9
assert_contains "start failed: says so" "$OUT" "could NOT be started"
assert_contains "start failed: the command" "$OUT" "cd $COMPOSE_DIR && docker compose start goldenhour-backend goldenhour-frontend"
new_case
seed_manifest
export PG_DUMP_RC=1 RUNNING=false
run_rollback v9 v9
assert_not_contains "was not running: not started" "$(log_calls)" "compose start"
assert_contains "says so" "$OUT" "was not running before this run"

echo "-- 12: a run that ends between the confirmation and the stop says nothing changed"
new_case
seed_manifest
# shellcheck disable=SC2016 # the stub expands its own variables
printf '#!/bin/bash\n[[ "${@: -1}" != *rollback-v9.sh ]] || exit 1\nexec /bin/cp "$@"\n' > "$CASE/bin/cp"
chmod +x "$CASE/bin/cp"
run_rollback v9 v9
assert_eq "exit 1" 1 "$((RC != 0))"
assert_contains "says so after a failed write" "$OUT" "nothing was changed"
new_case
seed_manifest
: > "$CASE/notadir"
(
    exec 9>"$R/.rollback.lock"
    flock -n 9
    run_rollback v9 v9
    printf '%s' "$OUT" > "$CASE/second"
)
assert_contains "lock refusal says nothing changed" "$(cat "$CASE/second")" "Nothing was changed"

echo "-- 5: covered above. 7: an interrupted undo run again names the FIRST dump as the state replaced"
rolled_back
export UP_RC=1
undo v9
first_replaced="$(find "$R" -name 'goldenhour_pre-rollback-v9-undo-*.sql.gz')"
export UP_RC=0
undo v9
assert_eq "exit 0" 0 "$RC"
assert_contains "the first" "$OUT" "The state this undo replaced is saved in $first_replaced"
assert_contains "the second, as what it is" "$OUT" "This run's safety dump (an earlier run may already have restored by then): $R/goldenhour_pre-rollback-v9-undo-"
echo "-- 7: a run that committed nothing does not count as having replaced anything"
rolled_back
export RESTORE_RC=3
undo v9
rm -f "$R"/goldenhour_pre-rollback-v9-undo-*
export RESTORE_RC=0
undo v9
assert_not_contains "one dump, one line" "$OUT" "This run's safety dump (an earlier"

echo "-- 9/10: printed commands work from any directory"
new_case
seed_manifest
export SCHEMA_RC=2
rel="$(realpath --relative-to="$CASE" "$SCRIPTS/rollback.sh")"
OUT="$(cd "$CASE" && printf 'v9\n' | BACKUP_DIR=backups COMPOSE_DIR=compose bash "$rel" v9 2>&1)"
assert_contains "absolute script" "$OUT" "Next:     BACKUP_DIR=$CASE/backups COMPOSE_DIR=$CASE/compose DEPLOYED_IMAGES_LEDGER=$DEPLOYED_IMAGES_LEDGER bash $SCRIPTS/rollback.sh v9"
assert_contains "absolute undo" "$OUT" "To undo: bash $R/undo-rollback-v9.sh"
new_case
seed_manifest
mkdir "$PIN.partial"
run_rollback v9 v9
assert_not_contains "no 'fix the error above, then'" "$OUT" "then bash"

echo "-- 11: an undo to no pin never says the pin matches"
rolled_back
export UP_RC=1
undo v9
assert_not_contains "no match claimed" "$OUT" "pin matches"
assert_contains "says there is none" "$OUT" "Images:   not pinned"

echo "-- 13: the safety dump does not wait for ever on a lock, and names the cause"
new_case
seed_manifest
export PG_DUMP_RC=1 DUMP_ERR="pg_dump: error: query failed: ERROR:  canceling statement due to lock timeout"
run_rollback v9 v9
assert_contains "flag" "$(log_calls)" "--lock-wait-timeout=60s"
assert_contains "cause" "$OUT" "another session held a lock"

echo "-- 14: without flock it warns"
new_case
seed_manifest
nolock="$CASE/nolock"
mkdir "$nolock"
for tool in /usr/bin/* /bin/*; do
    [[ "${tool##*/}" = flock ]] || ln -sf "$tool" "$nolock/${tool##*/}"
done
OUT="$(printf 'v9\n' | PATH="$CASE/bin:$nolock" bash "$SCRIPTS/rollback.sh" v9 2>&1)"
RC=$?
assert_eq "exit 0" 0 "$RC"
assert_contains "warns" "$OUT" "WARNING: flock is not installed"

echo "-- 15: dumps, saved pin and report are private; the pin Compose reads is not"
new_case
seed_manifest
echo '# Written by scripts/auto-rollback.sh (AUTOMATIC)' > "$PIN"
chmod 644 "$PIN"
run_rollback v9 v9
for f in "$R"/goldenhour_pre-rollback-v9-* "$R/rollback-report-v9.txt"; do
    assert_eq "600 ${f##*/}" 600 "$(stat -c %a "$f")"
done
assert_eq "the rollback's pin" 644 "$(stat -c %a "$PIN")"
undo v9
assert_eq "the pin the undo put back" 644 "$(stat -c %a "$PIN")"

echo "-- 17: the undo file carries its settings; the script copy is refreshed; a missing saved pin is refused"
new_case
seed_manifest
echo "stale copy" > "$R/rollback-v9.sh"
export PG_USER=someone
run_rollback v9 v9
unset PG_USER
assert_eq "copy refreshed" 0 "$(cmp -s "$SCRIPTS/rollback.sh" "$R/rollback-v9.sh"; echo $?)"
: > "$CALL_LOG"
OUT="$(printf 'v9\n' | env -u BACKUP_DIR -u COMPOSE_DIR -u DEPLOYED_IMAGES_LEDGER bash "$R/undo-rollback-v9.sh" 2>&1)"
RC=$?
assert_eq "undo with a bare environment: exit 0" 0 "$RC"
assert_contains "with the rollback's database user" "$(log_calls)" "psql -U someone"
assert_file_has "ledger too" "$R/undo-rollback-v9.sh" "DEPLOYED_IMAGES_LEDGER="
new_case
seed_manifest
echo '# Written by scripts/auto-rollback.sh (AUTOMATIC)' > "$PIN"
run_rollback v9 v9
rm "$R"/goldenhour_pre-rollback-v9-*.override.yml
undo v9
assert_eq "exit 1" 1 "$RC"
assert_contains "says so" "$OUT" "saved override file is missing"
assert_eq "docker not asked" "" "$(log_calls)"
echo "-- 17: 'pinned' is not said before the undo has put the pin back"
new_case
seed_manifest
echo '# Written by scripts/auto-rollback.sh (AUTOMATIC)' > "$PIN"
run_rollback v9 v9
mkdir "$PIN.partial"
undo v9
assert_eq "exit 1" 1 "$((RC != 0))"
assert_contains "not yet pinned" "$OUT" "NOT pinned"
assert_not_contains "no match claimed" "$OUT" "pin matches"

# kill_after TOOL TARGET: TOOL does its work, then TERM reaches the script, once, if its last argument is TARGET.
# shellcheck disable=SC2016 # the stub expands its own variables
kill_after() {
    printf '#!/bin/bash\n/bin/%s "$@" || exit\n[[ "${@: -1}" != "%s" ]] || kill -TERM "$PPID"\n' "$1" "$2" > "$CASE/bin/$1"
    chmod +x "$CASE/bin/$1"
}
echo "-- killed just after the pin was written: it is not called 'NOT pinned'"
new_case
seed_manifest
kill_after mv "$PIN"
run_rollback v9 v9
assert_eq "not a success" 1 "$((RC != 0))"
assert_contains "pinned" "$OUT" "Production is pinned"
assert_not_contains "not 'NOT pinned'" "$OUT" "NOT pinned"
for saved in none auto; do
    new_case
    seed_manifest
    [[ $saved = none ]] || echo '# Written by scripts/auto-rollback.sh (AUTOMATIC)' > "$PIN"
    run_rollback v9 v9
    if [[ $saved = none ]]; then kill_after rm "$PIN"; else kill_after mv "$PIN"; fi
    undo v9
    assert_not_contains "undo, $saved: no 'up' before the configuration is back" "$OUT" "up -d"
    assert_eq "undo, $saved: not a success" 1 "$((RC != 0))"
    assert_not_contains "undo, $saved: not 'NOT pinned'" "$OUT" "NOT pinned"
    assert_contains "undo, $saved: pin state told" "$OUT" "$([[ $saved = none ]] && echo 'Images:   not pinned' || echo 'the image pin matches')"
done

# start_by_hand: what a pasted 'up', a deploy, a 'start' or a host reboot does to the container.
start_by_hand() {
    echo "$1 started-by-hand-$RANDOM$RANDOM" > "$STAMP_FILE"
    echo running > "$APP_FILE"
}
pin_of_v9() { head -n 1 "$PIN" 2>/dev/null; }
echo "-- 1: an undo whose 'up' failed, the app then started by hand: the old undo is refused and the dump named"
for how in pasted-up deploy-with-ledger deploy-without-ledger future-marker by-hand reboot removed; do
    rolled_back
    export UP_RC=1
    undo v9
    export UP_RC=0
    saved="$(sed -n 2p "$(marker)")"
    case $how in
        pasted-up) start_by_hand id-new ;;
        deploy-with-ledger) start_by_hand id-v2; echo '{"release": "v10"}' > "$DEPLOYED_IMAGES_LEDGER" ;;
        deploy-without-ledger) start_by_hand id-v2; rm -f "$DEPLOYED_IMAGES_LEDGER" ;;
        future-marker) start_by_hand id-v2; touch -t 209901010000 "$(marker)" ;;
        by-hand | reboot) start_by_hand id1 ;;
        removed) rm "$STAMP_FILE" ;;
    esac
    undo v9
    assert_eq "$how: exit 1" 1 "$RC"
    assert_contains "$how: refused" "$OUT" "UNDO REFUSED"
    assert_contains "$how: says the record is stale" "$OUT" "has been started or replaced since"
    assert_contains "$how: names the dump" "$OUT" "$saved"
    assert_eq "$how: nothing stopped or dumped" 0 "$(grep -c -E 'pg_dump|compose' "$CALL_LOG")"
    assert_file_exists "$how: dump kept" "$saved"
done
echo "-- 1: the same, not started since: the undo can be run again"
rolled_back
export UP_RC=1
undo v9
export UP_RC=0
undo v9
assert_eq "not stale: exit 0" 0 "$RC"

echo "-- 1: a container that cannot be read never counts, not even against an empty record"
rolled_back
rm "$STAMP_FILE"
export UP_RC=1
undo v9
export UP_RC=0
undo v9
assert_contains "refused" "$OUT" "UNDO REFUSED"

echo "-- 1: a rollback whose 'up' failed, redeploy, roll back again, undo: returns to the RECENT data"
new_case
seed_manifest
export UP_RC=1
run_rollback v9 v9
export UP_RC=0
first="$(sed -n 2p "$(marker)")"
rm "$PIN"
start_by_hand id-v2
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_contains "says the record is ignored" "$OUT" "its record is ignored"
assert_file_lacks "undo does not restore the old dump" "$R/undo-rollback-v9.sh" "$first"
assert_contains "the old one is still named at the end" "$OUT" "An older dump also exists: $first"

echo "-- 1: a stale marker with this rollback's pin: the undo runs, and names THIS run's dump as replaced"
new_case
seed_manifest
export UP_RC=1
run_rollback v9 v9
export UP_RC=0
start_by_hand id-new
undo v9
assert_eq "exit 0" 0 "$RC"
now="$(find "$R" -name 'goldenhour_pre-rollback-v9-undo-*.sql.gz')"
assert_contains "replaced is this run's" "$OUT" "The state this undo replaced is saved in $now"

echo "-- 2: interrupted while stopping, and the stop finishes late: stopped again before the start"
new_case
seed_manifest
export STOP_LATE=1
run_rollback v9 v9
/bin/sleep 2
assert_eq "not a success" 1 "$((RC != 0))"
assert_eq "the application is up" running "$(cat "$APP_FILE")"
assert_contains "says so" "$OUT" "started again and healthy"

echo "-- 3: Ctrl-C in the dump says at once what happens, and a second Ctrl-C does not cut it short"
new_case
seed_manifest
export INT_IN_DUMP=1 INT_IN_HEALTH=1
OUT="$(printf 'v9\n' | setsid -w bash "$SCRIPTS/rollback.sh" v9 2>&1)"
assert_contains "at once" "$OUT" "Starting the application again; this can take 3 minutes."
assert_contains "finished the report" "$OUT" "started again and healthy"
assert_contains "in the file" "$(report_file)" "started again and healthy"
echo "-- 6: a restart that is not healthy is not called healthy"
new_case
seed_manifest
export PG_DUMP_RC=1 HEALTH_RC=1
run_rollback v9 v9
assert_contains "says not healthy" "$OUT" "NOT healthy yet"
assert_not_contains "no claim" "$OUT" "again and healthy"

echo "-- 6: a restore that fails leaves an earlier run's marker as it was"
new_case
seed_manifest
export SCHEMA_RC=2
run_rollback v9 v9
export SCHEMA_RC=0 RESTORE_RC=3 RUNNING=false
cp "$(marker)" "$CASE/marker.before"
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_eq "marker unchanged" 0 "$(cmp -s "$CASE/marker.before" "$(marker)"; echo $?)"

echo "-- 4: the undo file is rewritten only once the restore is confirmed"
rolled_back
cp "$R/undo-rollback-v9.sh" "$CASE/undo.first"
export RESTORE_RC=3
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_eq "failed second run keeps the first undo" 0 "$(cmp -s "$CASE/undo.first" "$R/undo-rollback-v9.sh"; echo $?)"
new_case
seed_manifest
export KILL_DURING_RESTORE=1
run_rollback v9 v9
assert_file_missing "no undo file while the restore is unconfirmed" "$R/undo-rollback-v9.sh"
assert_not_contains "and none offered" "$OUT" "To undo"

echo "-- 4: a second rollback says where its undo goes, and only names an older dump"
new_case
seed_manifest
run_rollback v9 v9
assert_not_contains "first run: says nothing of older dumps" "$OUT" "older dump"
assert_not_contains "nor that there is none" "$OUT" "nothing saved"
first="$(sed -n "s|^# State before the rollback of v9: ||p" "$PIN")"
rm -f "$RESTORED_SQL"
run_rollback v9 v9
second="$(sed -n "s|^# State before the rollback of v9: ||p" "$PIN")"
assert_contains "undo goes to the second" "$OUT" "back to the database saved in $second"
assert_contains "the older one, as information" "$OUT" "An older dump also exists: $first"
assert_not_contains "no command for it" "$OUT" "--undo"

echo "-- 5a: only the frontend was up: it is put back, the backend is left"
new_case
seed_manifest
export PG_DUMP_RC=1 RUNNING=false FRONTEND_RUNNING=true
run_rollback v9 v9
assert_contains "frontend started" "$(cat "$CALL_LOG")" "compose start goldenhour-frontend"
assert_not_contains "backend not started" "$(cat "$CALL_LOG")" "compose start goldenhour-backend"
assert_contains "says so" "$OUT" "goldenhour-frontend"

echo "-- 5b: a signal right after the marker is written says nothing was changed and leaves no marker"
new_case
seed_manifest
# A copy that signals itself between the marker write and 'stage restoring': no stub can reach that point.
# shellcheck disable=SC2016 # for sed, not this shell
sed 's/^stage restoring$/kill -TERM $$\nstage restoring/' "$SCRIPTS/rollback.sh" > "$CASE/cut.sh"
assert_eq "the copy was cut" 1 "$(grep -c '^kill -TERM' "$CASE/cut.sh")"
OUT="$(printf 'v9\n' | bash "$CASE/cut.sh" v9 2>&1)"
assert_contains "says so" "$OUT" "nothing was changed"
assert_file_missing "no marker" "$(marker)"

echo "-- 5c: a failed undo after an unfinished run does not offer to restart the pin's images"
rolled_back
mkdir "$PIN.partial"
echo '# Written by scripts/auto-rollback.sh (AUTOMATIC)' > "$CASE/x"
export UP_RC=1
undo v9
export UP_RC=0 RESTORE_RC=3 RUNNING=false
rmdir "$PIN.partial"
printf '%s\n' "# Written by scripts/rollback.sh (the MANUAL rollback, database restored) for release v9" > "$PIN"
undo v9
assert_contains "failed" "$OUT" "was not committed"
assert_not_contains "no restart offered" "$OUT" "restart what was running before"

echo "-- 5e: a signal between the health wait and the final text"
new_case
seed_manifest
cat > "$CASE/bin/date" <<'EOT'
#!/bin/bash
# The first note after the health check has answered is the final text: TERM there, once.
if [[ "$*" == *%H:%M:%SZ ]] && grep -q actuator "$CALL_LOG" && [[ ! -e "$CALL_LOG.killed" ]]; then
    touch "$CALL_LOG.killed"
    kill -TERM "$PPID"
fi
exec /bin/date "$@"
EOT
chmod +x "$CASE/bin/date"
run_rollback v9 v9
assert_contains "not silent" "$OUT" "Database: RESTORED"
assert_contains "site" "$OUT" "Site:     started"

# A terminal does not end the input after the version is typed: nothing may read on from it.
# open_stdin SCRIPT ARGS...: the version is typed and the input then stays open, as a terminal's does.
open_stdin() {
    rm -f "$CASE/tty"
    mkfifo "$CASE/tty"
    exec 7<>"$CASE/tty"
    printf 'v9\n' >&7
    OUT="$(timeout 10 bash "$@" 2>&1 <&7)"
    RC=$?
    exec 7>&-
}
echo "-- the terminal stays open: neither the rollback nor the undo waits for more input"
new_case
seed_manifest
open_stdin "$SCRIPTS/rollback.sh" v9
assert_contains "rollback finishes" "$OUT" "ROLLBACK COMPLETE"
open_stdin "$R/undo-rollback-v9.sh"
assert_contains "undo finishes" "$OUT" "UNDO COMPLETE"

# recreate: a failed 'up' that has made a new backend container and never started it.
recreate() { export UP_RC=1 UP_RECREATES=1; }
echo "-- 3: 'up' fails after recreating, three times, then works: the undo returns to the recent data"
new_case
seed_manifest
recreate
run_rollback v9 v9
first="$(sed -n 2p "$(marker)")"
for again in 2 3; do
    rm -f "$RESTORED_SQL"
    run_rollback v9 v9
    assert_eq "run $again still knows the first state" "$first" "$(sed -n 2p "$(marker)")"
done
unset UP_RECREATES
export UP_RC=0
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_contains "undo goes to the recent data" "$OUT" "back to the database saved in $first"
assert_file_has "undo file" "$R/undo-rollback-v9.sh" "$first"
echo "-- 3: but if the app did start before 'up' failed, the record is stale"
new_case
seed_manifest
export UP_RC=1 UP_STARTS=1
run_rollback v9 v9
first="$(sed -n 2p "$(marker)")"
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_eq "not the first run's state" 1 "$([[ "$(sed -n 2p "$(marker)")" != "$first" ]] && echo 1 || echo 0)"
unset UP_STARTS

echo "-- 3: an undo whose 'up' failed that way can be run again"
rolled_back
recreate
undo v9
unset UP_RECREATES
export UP_RC=0
undo v9
assert_eq "exit 0" 0 "$RC"
assert_contains "complete" "$OUT" "UNDO COMPLETE"

echo "-- 4: an old undo file is not let through on a later run's marker"
for cut in before-undo-file after-pin; do
    rolled_back
    cp "$R/undo-rollback-v9.sh" "$CASE/undo.first"
    rm "$PIN"
    start_by_hand id-fixed-forward
    rm -f "$RESTORED_SQL"
    if [[ $cut = before-undo-file ]]; then export KILL_DURING_RESTORE=1; run_rollback v9 v9; export KILL_DURING_RESTORE=""
    else export SCHEMA_RC=2; run_rollback v9 v9; export SCHEMA_RC=0; cp "$CASE/undo.first" "$R/undo-rollback-v9.sh"; fi
    second="$(sed -n 2p "$(marker)")"
    cp "$CASE/undo.first" "$R/undo-rollback-v9.sh"
    undo v9
    assert_eq "$cut: exit 1" 1 "$RC"
    assert_contains "$cut: refused" "$OUT" "UNDO REFUSED"
    assert_contains "$cut: the second run's dump" "$OUT" "$second"
    assert_not_contains "$cut: no 'up' offered with an unfinished run" "$OUT" "If the site is down"
    assert_eq "$cut: nothing stopped" 0 "$(grep -c -E 'pg_dump|compose' "$CALL_LOG")"
done
rolled_back
rm "$PIN"
undo v9
assert_contains "with no unfinished run the refusal says how to start the site" "$OUT" \
    "If the site is down: cd $COMPOSE_DIR && docker compose up -d --no-deps"

echo "-- a second run killed in the restore names the state before the first"
new_case
seed_manifest
export SCHEMA_RC=2
run_rollback v9 v9
first="$(sed -n 2p "$(marker)")"
export SCHEMA_RC=0 KILL_DURING_RESTORE=1
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_contains "named" "$OUT" "before the first of these runs is saved in $first"

echo "-- only the frontend was up and it cannot be started: the command names it alone"
new_case
seed_manifest
export PG_DUMP_RC=1 RUNNING=false FRONTEND_RUNNING=true START_RC=1
run_rollback v9 v9
assert_contains "command" "$OUT" "docker compose start goldenhour-frontend"
assert_not_contains "not both" "$OUT" "docker compose start goldenhour-backend goldenhour-frontend"

echo "-- a STALE undo record's replaced dump is not taken as this run's"
rolled_back
export UP_RC=1
undo v9
export UP_RC=0
old="$(sed -n 5p "$(marker)")"
start_by_hand id-new
printf '%s\n' "# Written by scripts/rollback.sh (the MANUAL rollback, database restored) for release v9" > "$PIN"
/bin/sleep 1
undo v9
assert_eq "exit 0" 0 "$RC"
assert_not_contains "not the old one" "$OUT" "replaced is saved in $old"
assert_contains "this run's" "$OUT" "replaced is saved in $R/goldenhour_pre-rollback-v9-undo-"

echo "-- 6: a client that reads its input gets none from the terminal"
new_case
seed_manifest
export COMPOSE_READS=1
open_stdin "$SCRIPTS/rollback.sh" v9
assert_contains "rollback finishes" "$OUT" "ROLLBACK COMPLETE"
open_stdin "$R/undo-rollback-v9.sh"
assert_contains "undo finishes" "$OUT" "UNDO COMPLETE"

# deploy_v10: a fix is deployed over the rollback of v9 and has its own point to roll back to.
deploy_v10() {
    rm "$PIN"
    start_by_hand id-v10
    cp "$R/v9.json" "$R/v10.json"
}
echo "-- 1: no 'up' is offered while any version has an unfinished run"
rolled_back
deploy_v10
rm -f "$RESTORED_SQL"
export SCHEMA_RC=2
run_rollback v10 v10
export SCHEMA_RC=0
rm -f "$PIN"
undo v9
assert_contains "another version: refused" "$OUT" "UNDO REFUSED"
assert_not_contains "another version: no up" "$OUT" "up -d"
rolled_back
deploy_v10
export SCHEMA_RC=2
rm -f "$RESTORED_SQL"
run_rollback v9 v9
export SCHEMA_RC=0
rm -f "$PIN" "$STAMP_FILE"
undo v9
assert_contains "container removed: refused" "$OUT" "UNDO REFUSED"
assert_not_contains "container removed: no up" "$OUT" "up -d"

# printed PREFIX: the rest of the first output line that starts with PREFIX.
printed() { sed -n "s|^$1||p" <<<"$OUT" | head -n 1; }
# follow COMMAND: run a printed command as the reader would.
follow() {
    rm -f "$RESTORED_SQL"
    : > "$CALL_LOG"
    OUT="$(printf 'v9\n' | bash -c "$1" 2>&1)"
    RC=$?
}
echo "-- 2: every later restore of the first state fails: the refusal gives the undo of the run that stopped"
rolled_back
cp "$R/undo-rollback-v9.sh" "$CASE/undo.first"
export KILL_DURING_RESTORE=1
rm -f "$RESTORED_SQL"
run_rollback v9 v9
export KILL_DURING_RESTORE=""
second="$(sed -n 2p "$(marker)")"
undo v9
command="$(printed "To put back what that run saved: ")"
assert_contains "names the state that run saved" "$command" "--undo v9 $second"
export RESTORE_RC=3
follow "$command"
assert_eq "a failed restore: exit 1" 1 "$RC"
again="$(printed "  Next:     ")"
assert_eq "the re-run keeps the arguments" "$command" "$again"
export RESTORE_RC=0
follow "$again"
assert_eq "exit 0" 0 "$RC"
assert_contains "complete" "$OUT" "UNDO COMPLETE"
assert_eq "the site is up" running "$(cat "$APP_FILE")"

echo "-- 3: a completed rollback is running and a second restore is refused: 'up' is right"
rolled_back
export RESTORE_RC=3
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_contains "up" "$OUT" "Next:     cd $COMPOSE_DIR && docker compose up -d --no-deps"
assert_not_contains "no warning" "$OUT" "Do not start"
rolled_back
export PG_DUMP_RC=1 RUNNING=false
run_rollback v9 v9
assert_contains "nothing was running, a pin: up" "$OUT" "To start it: cd $COMPOSE_DIR && docker compose up -d --no-deps"

echo "-- 4: a quick second Ctrl-C during the last 'up' still ends with a report"
new_case
seed_manifest
export INT_IN_UP=1
OUT="$(printf 'v9\n' | setsid -w bash "$SCRIPTS/rollback.sh" v9 2>&1)"
assert_contains "reported" "$OUT" "ROLLBACK OF v9 DID NOT FINISH."
assert_contains "with the next command" "$(report_file)" "docker compose up -d"

echo "-- 5: killed while the undo file is written: the earlier one is left whole"
rolled_back
cp "$R/undo-rollback-v9.sh" "$CASE/undo.first"
sed '/echo .#!\/bin\/bash./a kill -KILL $$' "$SCRIPTS/rollback.sh" > "$CASE/cut.sh"
rm -f "$RESTORED_SQL"
printf 'v9\n' | bash "$CASE/cut.sh" v9 >/dev/null 2>&1
assert_eq "unchanged" same "$(cmp -s "$CASE/undo.first" "$R/undo-rollback-v9.sh" && echo same || echo changed)"

echo "-- a first rollback cut off after its restore, then a restore that keeps failing: the way back is printed"
for ending in RESTORE_RC=3 LOSE_MARK=1; do
    new_case
    seed_manifest
    export SCHEMA_RC=2
    run_rollback v9 v9
    export SCHEMA_RC=0
    first="$(sed -n 2p "$(marker)")"
    export "${ending?}"
    rm -f "$RESTORED_SQL"
    run_rollback v9 v9
    command="$(sed -n 's|^            ||p' <<<"$OUT" | grep -- '--undo')"
    assert_contains "$ending: names the first state" "$command" "--undo v9 $first -"
    export RESTORE_RC=0 LOSE_MARK=""
    follow "$command"
    assert_contains "$ending: complete" "$OUT" "UNDO COMPLETE"
    assert_contains "$ending: from the first state" "$OUT" "Restoring $first"
    assert_eq "$ending: the site is up" running "$(cat "$APP_FILE")"
done
for ending in RESTORE_RC=3 LOSE_MARK=1; do
    new_case
    seed_manifest
    export "${ending?}"
    run_rollback v9 v9
    assert_not_contains "$ending, first unbroken run: not printed" "$OUT" "--undo"
done
echo "-- the earlier run's dump is gone: this run's own is not offered as the first state"
new_case
seed_manifest
export SCHEMA_RC=2
run_rollback v9 v9
export SCHEMA_RC=0 RESTORE_RC=3
rm -f "$(sed -n 2p "$(marker)")" "$RESTORED_SQL"
run_rollback v9 v9
assert_not_contains "not printed" "$OUT" "--undo"

# ---- configuration: nginx.conf and docker-compose.yml go back with the images ------------------------
# compose_text LABEL [DATA_DIR]
compose_text() {
    printf '%s\n' "# $1" 'services:' '  goldenhour-db:' '    image: postgres:17-alpine' '    volumes:' \
        "      - ${2:-/srv/pg}:/var/lib/postgresql/data" '  goldenhour-frontend:' '    image: x'
}
# seed_config: what pre-release-backup.sh saved (OLD), and what the release then put on the host (NEW).
seed_config() {
    seed_manifest
    sed 's|^  "dump"|  "nginx_conf": "v9.nginx.conf",\n  "compose_file": "v9.docker-compose.yml",\n  "dump"|' "$R/v9.json" > "$CASE/m"
    cp "$CASE/m" "$R/v9.json"
    echo "OLD nginx" > "$R/v9.nginx.conf"
    compose_text OLD > "$R/v9.docker-compose.yml"
    echo "NEW nginx" > "$COMPOSE_DIR/nginx.conf"
    compose_text NEW > "$COMPOSE_DIR/docker-compose.yml"
}
nginx_now() { cat "$COMPOSE_DIR/nginx.conf"; }
compose_now() { head -n 1 "$COMPOSE_DIR/docker-compose.yml"; }
config_now() { echo "$(nginx_now) / $(compose_now)"; }
OLD_CONFIG="OLD nginx / # OLD"
NEW_CONFIG="NEW nginx / # NEW"
held() { find "$R" -maxdepth 1 -type d -name "config-before-$1-v9-*" | sort | head -n 1; }
never_the_database() {
    assert_not_contains "$1: the database container is never started or recreated" \
        "$(grep 'docker compose' "$CALL_LOG")" "goldenhour-db"
    assert_eq "$1: every up is --no-deps" "" "$(grep ' up -d' "$CALL_LOG" | grep -v -- '--no-deps')"
}

echo "-- config: the rollback puts both files back before the old images start, and the undo returns them"
new_case
seed_config
# shellcheck disable=SC2016 # the stub expands its own variables
sed 's|^    \*" up -d "\*)$|    *" up -d "*)\n        cat "$COMPOSE_DIR/nginx.conf" > "$CALL_LOG.at-up"; head -n 1 "$COMPOSE_DIR/docker-compose.yml" >> "$CALL_LOG.at-up"|' "$CASE/bin/docker" > "$CASE/d" && cp "$CASE/d" "$CASE/bin/docker"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_eq "in place when up runs" "OLD nginx
# OLD" "$(cat "$CALL_LOG.at-up")"
assert_eq "and afterwards" "$OLD_CONFIG" "$(config_now)"
assert_contains "the plan says so" "$OUT" "nginx.conf:          put back as saved before v9"
assert_contains "the end says so" "$OUT" "nginx.conf: as saved before v9"
assert_contains "compose too" "$OUT" "docker-compose.yml: as saved before v9"
assert_eq "the outgoing pair is saved" "$NEW_CONFIG" "$(cat "$(held rollback)/nginx.conf") / $(head -n 1 "$(held rollback)/docker-compose.yml")"
assert_eq "privately" 700 "$(stat -c %a "$(held rollback)")"
assert_eq "nginx.conf readable by nginx" 644 "$(stat -c %a "$COMPOSE_DIR/nginx.conf")"
assert_eq "compose file too" 644 "$(stat -c %a "$COMPOSE_DIR/docker-compose.yml")"
never_the_database rollback
undo v9
assert_eq "undo: exit 0" 0 "$RC"
assert_eq "undo: the configuration from before the rollback" "$NEW_CONFIG" "$(config_now)"
assert_eq "undo: in place when up runs" "NEW nginx
# NEW" "$(cat "$CALL_LOG.at-up")"
assert_contains "undo: says so" "$OUT" "nginx.conf: as before the rollback"
never_the_database undo

echo "-- config: an nginx.conf already matching the saved one but owner-only is made readable"
new_case
seed_config
cp "$R/v9.nginx.conf" "$COMPOSE_DIR/nginx.conf"
chmod 600 "$COMPOSE_DIR/nginx.conf"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_eq "readable by nginx" 644 "$(stat -c %a "$COMPOSE_DIR/nginx.conf")"

echo "-- config: a hand edit made after the rollback is kept when the undo replaces it"
new_case
seed_config
run_rollback v9 v9
echo "HAND nginx" > "$COMPOSE_DIR/nginx.conf"
undo v9
assert_eq "undo: exit 0" 0 "$RC"
assert_eq "kept" "HAND nginx" "$(cat "$(held undo)/nginx.conf")"
assert_contains "and named" "$OUT" "$(held undo)"

echo "-- config: a manifest from before the configuration fields: images only, and said"
new_case
seed_manifest
echo "NEW nginx" > "$COMPOSE_DIR/nginx.conf"
compose_text NEW > "$COMPOSE_DIR/docker-compose.yml"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_eq "untouched" "$NEW_CONFIG" "$(config_now)"
assert_contains "plan" "$OUT" "nginx.conf:          NOT saved for v9: the current one stays"
assert_contains "end" "$OUT" "nginx.conf: the one that was there before this run"

echo "-- config: a saved file that is missing, unreadable or cannot be copied: go on, and say which is in place"
for how in missing unreadable uncopyable destination-is-directory; do
    new_case
    seed_config
    case $how in
        missing) rm "$R/v9.nginx.conf" ;;
        unreadable)
            rm "$R/v9.nginx.conf"
            mkdir "$R/v9.nginx.conf" ;;
        uncopyable) mkdir "$COMPOSE_DIR/nginx.conf.partial" ;;
        destination-is-directory)
            rm "$COMPOSE_DIR/nginx.conf"
            mkdir "$COMPOSE_DIR/nginx.conf" ;;
    esac
    run_rollback v9 v9
    assert_eq "$how: exit 0" 0 "$RC"
    [[ $how = destination-is-directory ]] || assert_eq "$how: the current nginx.conf stays" "NEW nginx" "$(nginx_now)"
    assert_eq "$how: the compose file still goes back" "# OLD" "$(compose_now)"
    assert_contains "$how: warned" "$OUT" "WARNING: nginx.conf NOT put back"
    assert_contains "$how: and at the end" "$OUT" "nginx.conf NOT put back"
done

echo "-- config: a current file that cannot be saved is not overwritten"
new_case
seed_config
# shellcheck disable=SC2016 # the stub expands its own variables
printf '#!/bin/bash\n[[ "${@: -1}" != *config-before-*nginx.conf.partial ]] || exit 1\nexec /bin/cp "$@"\n' > "$CASE/bin/cp"
chmod +x "$CASE/bin/cp"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_eq "left" "NEW nginx" "$(nginx_now)"
assert_eq "the other goes back" "# OLD" "$(compose_now)"
assert_contains "said" "$OUT" "is not saved anywhere, so it is not overwritten"

echo "-- config: an older docker-compose.yml that names another Postgres data directory is never restored"
for how in other-path named-volume env-pgdata long-syntax second-mount other-service unknown-live; do
    new_case
    seed_config
    case $how in
        other-path) compose_text OLD /Users/gregochr/goldenhour-data/postgres > "$R/v9.docker-compose.yml" ;;
        named-volume) compose_text OLD pgdata > "$R/v9.docker-compose.yml" ;;
        env-pgdata) printf '%s\n' '    environment:' '      PGDATA: /elsewhere' >> "$R/v9.docker-compose.yml" ;;
        long-syntax) printf '%s\n' '# OLD' 'services:' '  goldenhour-db:' '    volumes:' '      - type: bind' \
            '        source: /other' '        target: /var/lib/postgresql/data' > "$R/v9.docker-compose.yml" ;;
        second-mount) echo '      - /other:/var/lib/postgresql/data' >> "$R/v9.docker-compose.yml" ;;
        other-service) printf '%s\n' '# OLD' 'services:' '  goldenhour-db:' '    image: postgres:17-alpine' '  other:' \
            '    volumes:' '      - /srv/pg:/var/lib/postgresql/data' > "$R/v9.docker-compose.yml" ;;
        unknown-live) export DB_DIR="" ;;
    esac
    run_rollback v9 v9
    assert_eq "$how: exit 0" 0 "$RC"
    assert_eq "$how: the current compose file stays" "# NEW" "$(compose_now)"
    assert_eq "$how: nginx.conf still goes back" "OLD nginx" "$(nginx_now)"
    if [[ $how = unknown-live ]]; then why="the data directory the database is on could not be read"
    else why="it does not name the data directory the database is on (/srv/pg)"; fi
    assert_contains "$how: said" "$OUT" "docker-compose.yml NOT put back: $why"
    never_the_database "$how"
done
for spelled in '"/srv/pg:/var/lib/postgresql/data"' "'/srv/pg:/var/lib/postgresql/data:rw'" '/srv/pg/:/var/lib/postgresql/data'; do
    new_case
    seed_config
    { compose_text OLD | grep -v /var/lib/postgresql | sed '/    volumes:/a\      - '"${spelled//\//\\/}"; } > "$R/v9.docker-compose.yml"
    run_rollback v9 v9
    assert_eq "$spelled: restored" "# OLD" "$(compose_now)"
done
new_case
seed_config
cp "$SCRIPTS/../docker-compose.yml" "$R/v9.docker-compose.yml"
export DB_DIR=/home/gregochr/goldenhour-data/postgres
run_rollback v9 v9
assert_eq "the repository's own compose file passes the check" 0 "$(cmp -s "$R/v9.docker-compose.yml" "$COMPOSE_DIR/docker-compose.yml"; echo $?)"

echo "-- config: every early exit says which configuration is in place"
for how in STOP_RC=1 PG_DUMP_RC=1 RESTORE_RC=3 RESTORE_RC=1 SCHEMA_RC=2 UP_RC=1 KILL_DURING_RESTORE=1; do
    new_case
    seed_config
    export "${how?}"
    run_rollback v9 v9
    assert_eq "$how: failed" 1 "$((RC != 0))"
    case $how in
        SCHEMA_RC=2 | UP_RC=1) want="nginx.conf: as saved before v9" ;;
        *) want="nginx.conf: the one that was there before this run" ;;
    esac
    assert_contains "$how: says" "$OUT" "$want"
    assert_contains "$how: in the report" "$(report_file)" "$want"
done

echo "-- config: while a run is unfinished, the pair kept is the first run's"
new_case
seed_config
export SCHEMA_RC=2
run_rollback v9 v9
pair="$(sed -n 6p "$(marker)")"
export SCHEMA_RC=0
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_file_has "the undo names the first pair" "$R/undo-rollback-v9.sh" "$pair"
assert_eq "which holds the new release's files" "NEW nginx" "$(cat "$pair/nginx.conf")"
undo v9
assert_eq "and returns them" "$NEW_CONFIG" "$(config_now)"
echo "-- config: a record written by the script before this change has no pair: one is saved now"
new_case
seed_config
printf 'v9\n%s\n-\n%s\n' "$R/goldenhour_pre-v9.sql.gz" "id1 started-first" > "$(marker)"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_eq "restored" "$OLD_CONFIG" "$(config_now)"
undo v9
assert_eq "and undone" "$NEW_CONFIG" "$(config_now)"

echo "-- config: an undo command written before this change (no pair argument) leaves the files, and says so"
new_case
seed_config
run_rollback v9 v9
saved="$(sed -n "s|^# State before the rollback of v9: ||p" "$PIN")"
rm -f "$RESTORED_SQL"
run_rollback v9 --undo v9 "$saved" -
assert_eq "exit 0" 0 "$RC"
assert_eq "left" "$OLD_CONFIG" "$(config_now)"
assert_contains "said" "$OUT" "nginx.conf:          no saved copy"

# Kill the script just after the Nth step of the configuration work, then follow what it printed to the end.
# STEPS counts each copy, rename and mode change on a configuration file.
step_stubs() {
    local tool
    for tool in cp mv chmod; do
        # shellcheck disable=SC2016 # the stub expands its own variables
        printf '#!/bin/bash\n/bin/%s "$@"\nrc=$?\ncase "${@: -1}" in\n    *nginx.conf* | *docker-compose.yml*)\n        n=$(($(cat "$CALL_LOG.steps" 2>/dev/null || echo 0) + 1))\n        echo "$n" > "$CALL_LOG.steps"\n        [[ "$n" != "${KILL_STEP:-}" ]] || kill -%s "$PPID" ;;\nesac\nexit "$rc"\n' "$tool" "${1:-TERM}" > "$CASE/bin/$tool"
        chmod +x "$CASE/bin/$tool"
    done
}
# to_the_end: follow the printed "Next:" command until a run succeeds or none is printed.
to_the_end() {
    local command tries=0
    while [[ "$RC" -ne 0 ]] && [[ "$tries" -lt 4 ]]; do
        command="$(printed "  Next:     ")"
        [[ -n "$command" ]] || command="$(printed "  To start it: ")"
        [[ -n "$command" ]] || break
        rm -f "$CALL_LOG.steps"
        OUT="$(printf 'v9\n' | KILL_STEP="" bash -c "$command" 2>&1)"
        RC=$?
        tries=$((tries + 1))
    done
}
for signal in TERM KILL; do
    for mode in rollback undo; do
        step=1
        while [[ "$step" -le 30 ]]; do
            new_case
            seed_config
            [[ $mode = rollback ]] || run_rollback v9 v9
            step_stubs "$signal"
            export KILL_STEP="$step"
            if [[ $mode = rollback ]]; then run_rollback v9 v9; else undo v9; fi
            unset KILL_STEP
            if [[ "$RC" -eq 0 ]] && [[ "$(cat "$CALL_LOG.steps" 2>/dev/null || echo 0)" -lt "$step" ]]; then
                break
            fi
            want=$([[ $mode = rollback ]] && echo "$OLD_CONFIG" || echo "$NEW_CONFIG")
            if [[ $signal = TERM ]]; then
                assert_contains "$mode, TERM after step $step: says which configuration" "$OUT" "nginx.conf:"
                assert_eq "$mode, TERM after step $step: no partial file left" "" "$(find "$COMPOSE_DIR" -type f -name '*.partial')"
                assert_not_contains "$mode, TERM after step $step: never 'neither saved copy'" "$OUT" "neither saved copy"
                # Cut before the start, the run's record must not say it got that far.
                [[ "$RC" -eq 0 ]] || ! grep -qxF ready "$(marker)" 2>/dev/null \
                    || assert_eq "$mode, TERM after step $step: 'ready' only once the configuration is back" "$want" "$(config_now)"
                to_the_end
            else
                # Nothing can be printed after KILL: the same command is run again.
                if [[ $mode = rollback ]]; then run_rollback v9 v9; else undo v9; fi
            fi
            assert_eq "$mode, $signal after step $step: ends complete" 0 "$RC"
            assert_eq "$mode, $signal after step $step: right configuration" "$want" "$(config_now)"
            assert_eq "$mode, $signal after step $step: site up" running "$(cat "$APP_FILE")"
            assert_eq "$mode, $signal after step $step: nothing half written" "" "$(find "$COMPOSE_DIR" -type f -name '*.partial')"
            step=$((step + 1))
        done
        assert_eq "$mode $signal: the loop killed at every step and then ran out" 1 "$((step > 6 && step <= 30))"
    done
done

echo "-- 4a: undoing v9 while the rollback of v10 is unfinished names v10 and its commands"
for cut in SCHEMA_RC=2 KILL_DURING_RESTORE=1; do
    rolled_back
    deploy_v10
    rm "$PIN"
    printf '%s\n' "# Written by scripts/rollback.sh (the MANUAL rollback, database restored) for release v9" > "$PIN"
    rm -f "$RESTORED_SQL"
    export "${cut?}"
    run_rollback v10 v10
    export SCHEMA_RC=0 KILL_DURING_RESTORE=""
    [[ $cut = SCHEMA_RC=2 ]] || assert_contains "$cut: the pin is still v9's" "$(head -n 1 "$PIN")" "release v9"
    v10_saved="$(sed -n 2p "$R/.rollback-in-progress-v10")"
    cp "$R/.rollback-in-progress-v10" "$CASE/v10.marker"
    undo v9
    assert_eq "$cut: exit 1" 1 "$RC"
    assert_contains "$cut: refused" "$OUT" "UNDO REFUSED"
    assert_contains "$cut: names it" "$OUT" "the rollback of v10 did not finish"
    assert_contains "$cut: how to finish it" "$OUT" "bash $R/rollback-v10.sh v10"
    assert_contains "$cut: how to put it back" "$OUT" "--undo v10 $v10_saved"
    assert_not_contains "$cut: no command for v9 is offered" "$OUT" ".sh v9"
    assert_not_contains "$cut: nor its undo" "$OUT" "--undo v9"
    assert_not_contains "$cut: nor v9 again" "$OUT" "go back to the older release"
    assert_not_contains "$cut: no up" "$OUT" "up -d"
    assert_eq "$cut: nothing stopped or dumped" 0 "$(grep -c -E 'pg_dump|compose' "$CALL_LOG")"
    assert_eq "$cut: v10's record untouched" 0 "$(cmp -s "$CASE/v10.marker" "$R/.rollback-in-progress-v10"; echo $?)"
    command="$(printed "  Put back what it saved: ")"
    follow "$command"
    assert_eq "$cut: that command works" 0 "$RC"
done
echo "-- 4a: the newer of two unfinished runs can still be re-run"
new_case
seed_manifest
cp "$R/v9.json" "$R/v10.json"
export UP_RC=1
run_rollback v9 v9
export UP_RC=0 SCHEMA_RC=2
/bin/sleep 1
rm -f "$RESTORED_SQL"
run_rollback v10 v10
export SCHEMA_RC=0
rm -f "$RESTORED_SQL"
OUT="$(printf 'v10\n' | bash "$SCRIPTS/rollback.sh" --undo v10 "$(sed -n 2p "$R/.rollback-in-progress-v10")" - 2>&1)"
assert_contains "v10's undo runs" "$OUT" "UNDO COMPLETE"

echo "-- 4b: an undo whose up started the backend and failed on the frontend prints the up command on a re-run"
for saved_pin in none auto; do
    new_case
    seed_config
    [[ $saved_pin = none ]] || echo '# Written by scripts/auto-rollback.sh (AUTOMATIC)' > "$PIN"
    run_rollback v9 v9
    export UP_RC=1 UP_STARTS=1
    undo v9
    export UP_RC=0
    unset UP_STARTS
    undo v9
    assert_eq "$saved_pin: exit 1" 1 "$RC"
    assert_contains "$saved_pin: refused" "$OUT" "UNDO REFUSED"
    assert_contains "$saved_pin: the up command" "$OUT" "cd $COMPOSE_DIR && docker compose up -d --no-deps goldenhour-backend goldenhour-frontend"
    assert_eq "$saved_pin: nothing stopped" 0 "$(grep -c -E 'pg_dump|compose' "$CALL_LOG")"
done

echo "-- 4c: printed commands carry the settings that are not the defaults, and work from a bare shell"
new_case
seed_manifest
export PG_USER=someone PG_DB=goldenhour
export SCHEMA_RC=2
run_rollback v9 v9
export SCHEMA_RC=0
command="$(printed "  Next:     ")"
for setting in "BACKUP_DIR=$BACKUP_DIR " "COMPOSE_DIR=$COMPOSE_DIR " "PG_USER=someone " "DEPLOYED_IMAGES_LEDGER=$DEPLOYED_IMAGES_LEDGER "; do
    assert_contains "carries $setting" "$command" "$setting"
done
assert_not_contains "but not a default" "$command" "PG_DB="
assert_not_contains "nor another" "$command" "PG_CONTAINER="
export RESTORE_RC=3
rm -f "$RESTORED_SQL"
run_rollback v9 v9
export RESTORE_RC=0
command="$(sed -n 's|^            ||p' <<<"$OUT" | grep -- '--undo')"
: > "$CALL_LOG"
rm -f "$RESTORED_SQL"
OUT="$(printf 'v9\n' | env -u BACKUP_DIR -u COMPOSE_DIR -u DEPLOYED_IMAGES_LEDGER -u PG_USER bash -c "$command" 2>&1)"
assert_contains "from a bare shell" "$OUT" "UNDO COMPLETE"
assert_contains "with the same database user" "$(cat "$CALL_LOG")" "psql -U someone"
unset PG_USER PG_DB
new_case
export HOME="$CASE/home"
unset BACKUP_DIR COMPOSE_DIR DEPLOYED_IMAGES_LEDGER
BACKUP_DIR="$HOME/goldenhour-backups" COMPOSE_DIR="$HOME/goldenhour"
R="$BACKUP_DIR/pre-release"
mkdir -p "$R" "$COMPOSE_DIR"
seed_manifest
unset BACKUP_DIR COMPOSE_DIR
export SCHEMA_RC=2
run_rollback v9 v9
export SCHEMA_RC=0
assert_contains "all defaults: a plain command" "$OUT" "Next:     bash $SCRIPTS/rollback.sh v9"

echo "-- 4d: a saved pin that has been deleted: the undo stops safely and prints a way forward"
new_case
seed_config
echo '# Written by scripts/auto-rollback.sh (AUTOMATIC)' > "$PIN"
run_rollback v9 v9
rm "$R"/goldenhour_pre-rollback-v9-*.override.yml
undo v9
assert_eq "exit 1" 1 "$RC"
assert_contains "says so" "$OUT" "saved override file is missing"
assert_contains "says what the way does" "$OUT" ":latest"
command="$(printed "  Without the pin: ")"
assert_contains "a command" "$command" "--undo v9"
follow "$command"
assert_eq "it works" 0 "$RC"
assert_file_missing "unpinned" "$PIN"
assert_eq "configuration from before the rollback" "$NEW_CONFIG" "$(config_now)"
echo "-- 4d: an empty pin file is described, not printed as a blank line"
for content in "" $'\n'; do
    new_case
    seed_manifest
    printf '%s' "$content" > "$PIN"
    run_rollback v9 v9
    undo v9
    assert_eq "exit 0" 0 "$RC"
    assert_contains "described" "$OUT" "Image pin:   an empty override file (no image is pinned)"
done

echo "-- 4a: the order of two unfinished runs decides, and a run that restored nothing does not count as the later one"
two_unfinished() {
    new_case
    seed_manifest
    cp "$R/v9.json" "$R/v10.json"
    export UP_RC=1
    run_rollback v9 v9
    export UP_RC=0 SCHEMA_RC=2
    /bin/sleep 1
    rm -f "$RESTORED_SQL"
    run_rollback v10 v10
    export SCHEMA_RC=0
    v9_saved="$(sed -n 2p "$(marker)")"
    /bin/sleep 1
}
undo_of_v9() {
    rm -f "$RESTORED_SQL"
    : > "$CALL_LOG"
    OUT="$(printf 'v9\n' | bash "$SCRIPTS/rollback.sh" --undo v9 "$v9_saved" - 2>&1)"
    RC=$?
}
two_unfinished
undo_of_v9
assert_contains "the older run's undo is refused" "$OUT" "the rollback of v10 did not finish"
assert_eq "nothing stopped" 0 "$(grep -c -E 'pg_dump|compose' "$CALL_LOG")"
two_unfinished
export RESTORE_RC=3
rm -f "$RESTORED_SQL"
run_rollback v9 v9
export RESTORE_RC=0
undo_of_v9
assert_contains "still refused after a restore of v9 that committed nothing" "$OUT" "the rollback of v10 did not finish"
echo "-- 4a: another version's stale record does not block"
rolled_back
printf 'v10\n%s\n-\n%s\n' "$R/goldenhour_pre-v9.sql.gz" "id-gone 2020-01-01T00:00:00Z" > "$R/.rollback-in-progress-v10"
undo v9
assert_eq "exit 0" 0 "$RC"

echo "-- 4b: 'the undo had restored' is said only of an undo that got that far, with its pin still as it left it"
rolled_back
export KILL_DURING_RESTORE=1
undo v9
export KILL_DURING_RESTORE=""
rm "$PIN"
start_by_hand id-new
undo v9
assert_contains "cut in the restore: refused" "$OUT" "UNDO REFUSED"
assert_not_contains "cut in the restore: not said" "$OUT" "had restored the database"
rolled_back
export UP_RC=1 UP_STARTS=1
undo v9
export UP_RC=0
unset UP_STARTS
echo '# Written by scripts/auto-rollback.sh (AUTOMATIC)' > "$PIN"
undo v9
assert_contains "another pin since: refused" "$OUT" "UNDO REFUSED"
assert_not_contains "another pin since: no up" "$OUT" "up -d"
new_case
seed_manifest
export UP_RC=1 UP_STARTS=1
run_rollback v9 v9
export UP_RC=0
unset UP_STARTS
rm "$PIN" "$RESTORED_SQL"
OUT="$(printf 'v9\n' | bash "$SCRIPTS/rollback.sh" --undo v9 "$(sed -n 2p "$(marker)")" - 2>&1)"
assert_contains "a rollback's record: refused" "$OUT" "UNDO REFUSED"
assert_not_contains "a rollback's record is not called an undo" "$OUT" "had restored the database"

echo "-- review 1: a saved compose file that Compose cannot read is not put back, and every command still works"
new_case
seed_config
echo "UNREADABLE BY COMPOSE" >> "$R/v9.docker-compose.yml"
run_rollback v9 v9
assert_eq "exit 0" 0 "$RC"
assert_eq "the current file stays" "# NEW" "$(compose_now)"
assert_eq "nginx.conf still goes back" "OLD nginx" "$(nginx_now)"
assert_contains "said" "$OUT" "docker-compose.yml NOT put back: Compose cannot read the saved copy $R/v9.docker-compose.yml"
assert_contains "it may be another file" "$OUT" "or a file it needs, such as backend/.env"
assert_contains "where the reason is" "$OUT" "see $R/rollback-v9-"
assert_not_contains "what Compose quoted is not printed" "$OUT" "hunter2secret"
assert_not_contains "nor put in the report" "$(report_file)" "hunter2secret"
assert_contains "it is in the private log" "$(cat "$R"/rollback-v9-*.log)" "hunter2secret"
assert_contains "checked from the compose directory" "$(log_calls)" "compose --project-directory $COMPOSE_DIR -f $R/v9.docker-compose.yml config -q"
undo v9
assert_eq "and the undo works" 0 "$RC"

echo "-- review 2: a frontend that cannot load nginx.conf is not called complete, in either direction"
new_case
seed_config
export NGINX_BAD="OLD nginx"
run_rollback v9 v9
assert_eq "exit 1" 1 "$RC"
assert_contains "said" "$OUT" "ROLLBACK APPLIED — FRONTEND NOT HEALTHY, check: cd $COMPOSE_DIR && docker compose logs goldenhour-frontend"
assert_not_contains "never complete" "$OUT" "ROLLBACK COMPLETE"
assert_contains "the undo command" "$OUT" "To undo: bash $R/undo-rollback-v9.sh"
assert_eq "a few tries, not for ever" 5 "$(grep -c 'nginx -t' "$CALL_LOG")"
export NGINX_BAD="NEW nginx"
undo v9
assert_eq "undo: exit 1" 1 "$RC"
assert_contains "undo: said" "$OUT" "UNDO APPLIED — FRONTEND NOT HEALTHY"
command="$(printed "  To go back to the older release: ")"
assert_contains "undo: the way back" "$command" "rollback-v9.sh v9"
export NGINX_BAD=""
follow "$command"
assert_eq "undo: that command works" 0 "$RC"
new_case
seed_config
export NGINX_BAD="OLD nginx" HEALTH_RC=1
run_rollback v9 v9
assert_contains "the backend is reported first" "$OUT" "BACKEND NOT HEALTHY"
assert_eq "and nginx not asked" 0 "$(grep -c 'nginx -t' "$CALL_LOG")"

echo "-- review 3: rolling back v9 while v10's run is half done is refused, with the same two commands"
for cut in SCHEMA_RC=2 KILL_DURING_RESTORE=1; do
    new_case
    seed_manifest
    cp "$R/v9.json" "$R/v10.json"
    export "${cut?}"
    run_rollback v10 v10
    export SCHEMA_RC=0 KILL_DURING_RESTORE=""
    v10_saved="$(sed -n 2p "$R/.rollback-in-progress-v10")"
    rm -f "$RESTORED_SQL"
    : > "$CALL_LOG"
    run_rollback v9 v9
    assert_eq "$cut: exit 1" 1 "$RC"
    assert_contains "$cut: refused" "$OUT" "ROLLBACK REFUSED"
    assert_contains "$cut: names it" "$OUT" "the rollback of v10 did not finish"
    assert_contains "$cut: finish" "$OUT" "bash $R/rollback-v10.sh v10"
    assert_contains "$cut: or put back" "$OUT" "--undo v10 $v10_saved"
    assert_eq "$cut: nothing stopped or dumped" 0 "$(grep -c -E 'pg_dump|compose' "$CALL_LOG")"
    follow "$(printed "  Finish it:              ")"
    assert_eq "$cut: finishing works" 0 "$RC"
    follow "printf 'v9\n' | bash $SCRIPTS/rollback.sh v9"
done
new_case
seed_manifest
cp "$R/v9.json" "$R/v10.json"
export UP_RC=1
run_rollback v10 v10
export UP_RC=0
rm -f "$RESTORED_SQL"
run_rollback v9 v9
assert_eq "v10 restored and only its start failed: allowed" 0 "$RC"
new_case
seed_manifest
cp "$R/v9.json" "$R/v10.json"
export SCHEMA_RC=2
run_rollback v10 v10
export SCHEMA_RC=0
rm -f "$RESTORED_SQL" "$STAMP_FILE"
run_rollback v9 v9
assert_eq "a container that cannot be read does not refuse a rollback" 0 "$RC"

echo "-- review 5: the stop fails and so does the start: containers still running are not called down"
new_case
seed_manifest
export STOP_RC=1 START_RC=1
run_rollback v9 v9
assert_contains "running" "$OUT" "Site:     still running"
assert_not_contains "not down" "$OUT" "DOWN"

echo "-- review 6: cut just before the configuration is saved: the files are the ones that were there"
new_case
seed_config
# shellcheck disable=SC2016 # for sed, not this shell
sed 's/^    save_config "$ORIGINAL_CONFIG" ||/    kill -TERM $$\n&/' "$SCRIPTS/rollback.sh" > "$CASE/cut.sh"
assert_eq "the copy was cut" 1 "$(grep -c 'kill -TERM \$\$' "$CASE/cut.sh")"
OUT="$(printf 'v9\n' | bash "$CASE/cut.sh" v9 2>&1)"
assert_contains "nothing changed" "$OUT" "nothing was changed"
assert_contains "and the files say so" "$OUT" "nginx.conf: the one that was there before this run"
assert_not_contains "no doubt cast" "$OUT" "neither saved copy"
assert_not_contains "no empty directory named" "$OUT" "are in $R/config-before"

echo "-- review 7 and 8: an unreadable data directory is said to be so; fixing forward is a deploy"
new_case
seed_config
export DB_DIR=""
run_rollback v9 v9
assert_contains "said" "$OUT" "the data directory the database is on could not be read"
assert_not_contains "no empty brackets" "$OUT" "()"
assert_contains "fix forward by a deploy" "$OUT" "The way forward is a deploy"
assert_contains "and why not up" "$OUT" "do not run a bare 'docker compose up'"

echo "-- review A: a record from the script before this change: the commands use this script, not its old copy"
# The old copy takes only the four arguments of its day.
old_v10_record() {
    new_case
    seed_manifest
    cp "$R/v9.json" "$R/v10.json"
    printf '%s\n' "-- before v10" "-- PostgreSQL database dump complete" | gzip > "$R/v10-before.sql.gz"
    printf 'v10\n%s\n-\n%s\n' "$R/v10-before.sql.gz" "$(cat "$STAMP_FILE")" > "$R/.rollback-in-progress-v10"
    printf '#!/bin/bash\necho "Usage: the old script" >&2\nexit 2\n' > "$R/rollback-v10.sh"
}
for label in "  Finish it:              " "  Put back what it saved: "; do
    for starts in 0 1; do
        old_v10_record
        run_rollback v9 v9
        assert_contains "$label$starts: v9 refused" "$OUT" "ROLLBACK REFUSED"
        assert_not_contains "$label$starts: not the old copy" "$OUT" "rollback-v10.sh"
        command="$(printed "$label")"
        export UP_RC=$starts
        rm -f "$RESTORED_SQL"
        OUT="$(printf 'v10\n' | bash -c "$command" 2>&1)" # follow() types v9; this run is v10's
        RC=$?
        assert_eq "$label$starts: the command runs" "$starts" "$RC"
        assert_not_contains "$label$starts: no usage error" "$OUT" "Usage:"
        export UP_RC=0
        rm -f "$RESTORED_SQL"
        run_rollback v9 v9
        assert_eq "$label$starts: v9 is then allowed" 0 "$RC"
    done
done

finish_tests
