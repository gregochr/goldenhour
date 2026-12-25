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
    *ON_ERROR_STOP*)
        cat > "$RESTORED_SQL"
        [[ -z "${KILL_DURING_RESTORE:-}" ]] || kill -TERM "$PPID"
        exit "${RESTORE_RC:-0}" ;;
    *pg_dump*) echo "-- the current state"; exit "${PG_DUMP_RC:-0}" ;;
    *psql*)
        # After the restore, SCHEMA_AFTER is what the read returns; SCHEMA_RC makes it fail.
        if [[ -f "$RESTORED_SQL" ]]; then
            [[ "${SCHEMA_RC:-0}" = 0 ]] || exit "$SCHEMA_RC"
            echo "${SCHEMA_AFTER-190}"
        else
            echo "195"
        fi ;;
    "compose stop"*) exit "${STOP_RC:-0}" ;;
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
    export PG_DUMP_RC=0 RESTORE_RC=0 HEALTH_RC=0 SCHEMA_RC=0 STOP_RC=0 UP_RC=0 KILL_DURING_RESTORE=""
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
assert_eq "restored the pre-release dump" "-- the pre-release state" "$(cat "$RESTORED_SQL")"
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

finish_tests
