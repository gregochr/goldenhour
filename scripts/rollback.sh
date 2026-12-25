#!/bin/bash
# ============================================================================
# Roll production back to the state captured before a given release.
#
# THIS IS PLAN B. Fixing forward is almost always better: a rollback restores
# the database, which DISCARDS everything written since the release — new
# forecasts, outcomes, registrations. Reach for this only when forward is not
# available quickly enough.
#
# Reads the manifest written by pre-release-backup.sh and does three things
# that only work together:
#   1. stops the application, then dumps the CURRENT state, so the rollback is itself reversible
#   2. restores the pre-release dump
#   3. starts the exact image digests that were running before
#
# Step 3 uses digests rather than :latest, because after a bad release :latest
# is the bad release. The pin is written as soon as the restore succeeds, and the
# old images are started only if the restored schema version can be read and
# matches the manifest's (when the manifest recorded one). From the confirmation
# on, every early exit says what state the database and the site are in and what
# to run next, on the terminal and in pre-release/rollback-report-<version>.txt
# (an SSH session can drop). If it ends before the restore, the containers that
# were running are started again.
#
# THE RESTORE replaces the whole `public` schema (a --clean dump alone cannot
# drop a table that a newer release's foreign key depends on, and leaves that
# release's new tables behind) and COMMITs only if the whole dump was read: a
# stream that is cut anywhere leaves the database as it was. Schemas other than
# `public` are not touched by the drop.
#
# THERE IS ALSO AN AUTOMATIC, IMAGE-ONLY PATH: scripts/auto-rollback.sh, run by
# the deploy job when the post-deploy smoke check fails and SMOKE_ENFORCE is
# "true". It reads the same manifest and writes the same pin file, but it NEVER
# restores the database; this script is how a human does that. Both name
# themselves in the pin's header comment, so the deploy guard can say which of
# them wrote it. This script keeps its OWN copy of the manifest field reader below
# (scripts/lib/release-manifest.sh holds the other); scripts/test/
# manifest-field-parity.test.sh fails CI if the two lines differ.
#
# Usage:
#   ./scripts/rollback.sh              # list what can be rolled back to
#   ./scripts/rollback.sh v2.11.11     # roll back the release v2.11.11 introduced
#   bash <pre-release>/undo-rollback-v2.11.11.sh
#                                      # undo that: it calls a copy of this script with
#                                      #   --undo <version> <saved dump> <saved override|->
#                                      # so the undo has the same checks, safety dump and reports.
#                                      # Refused unless the pin is still that rollback's, or a run of it is
#                                      # unfinished and the application has not been started since.
#
# Best run inside tmux or screen. A dropped session does not stop it once it has begun stopping the containers
# (HUP is ignored from there on), only one run can work at a time, and it says where it is in the report file. Command
# output goes to pre-release/rollback-<version>-<time>.log (mode 600: a psql error can quote row data).
#
#   ACCEPT_SCHEMA=<version>  only after checking: start the old images although the restored schema is <version>
#                            and the manifest recorded another (manifests from before 2026-07-28 recorded "99").
# ============================================================================

set -euo pipefail

PG_CONTAINER="${PG_CONTAINER:-goldenhour-db}"
PG_DB="${PG_DB:-goldenhour}"
PG_USER="${PG_USER:-goldenhour}"
BACKUP_DIR="${BACKUP_DIR:-${HOME}/goldenhour-backups}"
COMPOSE_DIR="${COMPOSE_DIR:-${HOME}/goldenhour}"
LEDGER="${DEPLOYED_IMAGES_LEDGER:-${HOME}/goldenhour-data/deployed-images.json}"
# Absolute, so that every command this script prints works when pasted from any directory.
[[ "$BACKUP_DIR" = /* ]] || BACKUP_DIR="${PWD}/${BACKUP_DIR}"
[[ "$COMPOSE_DIR" = /* ]] || COMPOSE_DIR="${PWD}/${COMPOSE_DIR}"
[[ "$LEDGER" = /* ]] || LEDGER="${PWD}/${LEDGER}"
SELF="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
RELEASE_DIR="${BACKUP_DIR}/pre-release"
# Must be one of the names Compose auto-loads (docker-compose.override.yml /
# compose.override.yml). This was previously docker-compose.rollback.yml, which
# Compose ignores unless passed with -f — so the "pin" existed only for the one
# command below that named it explicitly, and the very next bare
# `docker compose up -d` would quietly resolve :latest back to the bad release
# while the banner and the file on disk both still claimed production was pinned.
OVERRIDE_FILE="${COMPOSE_DIR}/docker-compose.override.yml"

# See the long note in pre-release-backup.sh. Flyway's `version` is VARCHAR, so
# MAX(version) sorts as text and returns '99' when V134 is applied. Here that
# mattered more than in the backup script: both readings below were wrong the
# SAME way, so they agreed with each other and every check passed — while the
# ROLLBACK PLAN banner showed identical before/after versions and told the
# operator the restore was schema-neutral at exactly the moment they were
# deciding whether to discard production data.
SCHEMA_VERSION_SQL="SELECT COALESCE((
    SELECT version FROM flyway_schema_history
    WHERE success AND version IS NOT NULL
    ORDER BY CAST(SUBSTRING(version, '^[0-9]+') AS INTEGER) DESC, installed_rank DESC
    LIMIT 1), 'none')"

# The `|| true` is load-bearing, not defensive noise. Without it a MISSING key
# takes the whole script out silently: grep exits 1, pipefail promotes that to
# the pipeline's status, the bare command substitution makes it the assignment's
# status, and `set -e` kills the run — before printing anything. Every explicit
# error below is then unreachable for the one input it was written for, so the
# operator sees a rollback tool that exits 1 with no output, mid-incident.
# Reproduced against a manifest with no `schema_version` key: it died at the
# assignment and never reached the digest guard four lines down.
field() { grep -o "\"$1\": *\"[^\"]*\"" "$MANIFEST" | head -1 | cut -d'"' -f4 || true; }

# A dump is usable only if the whole file decompresses AND pg_dump got to its end: a dump cut short inside a
# valid gzip (or an empty one) restores "successfully" into a database with tables missing. The line is not the
# last one (\unrestrict follows it). Same function in pre-release-backup.sh (a test keeps them identical).
dump_complete() { gunzip -c "$1" 2>/dev/null | tail -n 20 | grep '^-- PostgreSQL database dump complete' >/dev/null; }

# The restore, as SQL around the dump. The first part replaces the schema (inside the same transaction); the
# second is sent only if gunzip read the whole dump. The marker row is how the script knows COMMIT happened.
# The lock timeout covers the DROP, the one statement that can wait on another session (the dump resets it).
COMMIT_MARK="goldenhour-restore-committed"
SQL_BEFORE="SET lock_timeout='60s';
BEGIN;
DROP SCHEMA public CASCADE;
CREATE SCHEMA public AUTHORIZATION pg_database_owner;
GRANT USAGE ON SCHEMA public TO PUBLIC;
COMMENT ON SCHEMA public IS 'standard public schema';"
SQL_AFTER="COMMIT;
SELECT '${COMMIT_MARK}';"
LOCK_CAUSE="  Cause:    another session held a lock for 60 s (a manual psql, or the nightly backup). Close it."

exec 3>&2 # the terminal: a signal can arrive while stderr is redirected, and the explanation must still be seen

# Output that must survive a dropped SSH session is written to a file first. Nothing secret goes in the report.
note() { { date -u +%Y-%m-%dT%H:%M:%SZ; printf '%s\n' "$@"; } >> "$REPORT" 2>/dev/null || true; }
report() { note "$@"; printf '%s\n' "$@" >&3 2>/dev/null || true; }
say() { echo "$@" 2>/dev/null || true; }
show_log() { tail -n 15 "$LOG" >&2 2>/dev/null || true; }

# --- No argument: show what is available --------------------------------------
if [[ $# -eq 0 ]]; then
    echo "Releases with a rollback point:"
    echo ""
    if ! ls "${RELEASE_DIR}"/*.json >/dev/null 2>&1; then
        echo "  (none — pre-release backups start from the next deploy)"
        exit 0
    fi
    for MANIFEST in "${RELEASE_DIR}"/*.json; do
        v="$(basename "$MANIFEST" .json)"
        taken="$(field taken_at)"
        schema="$(field schema_version)"
        echo "  ${v}  (captured ${taken:-unknown}, schema ${schema:-unknown})"
    done
    echo ""
    echo "Usage: $0 <version>    — rolls back the state that <version> replaced"
    exit 0
fi

# --- What this run is -----------------------------------------------------------
umask 077 # everything written below holds, or quotes, the user table
MODE=rollback
if [[ "$1" = "--undo" ]]; then
    [[ $# -eq 4 ]] || { echo "Usage: $0 --undo <version> <saved dump> <saved override|->" >&2; exit 2; }
    MODE=undo
    VERSION="$2"
    DUMP_FILE="$3"
    SAVED_PIN="$4"
else
    VERSION="$1"
fi
# The backend container as it is now. A new container, or a new start, means the application may have written since.
container_stamp() { docker inspect --format='{{.Id}} {{.State.StartedAt}}' goldenhour-backend 2>/dev/null || true; }
# A marker (version, dump, saved pin, container, replaced dump) counts only while that container is unchanged.
marker_current() {
    [[ -f "$1" ]] || return 1
    local now
    now="$(container_stamp)"
    [[ -n "$now" ]] && [[ "$(sed -n 4p "$1")" = "$now" ]]
}
# One marker per version: a run that got as far as the restore and has not been followed by a successful `up`.
MARKER="${RELEASE_DIR}/.rollback-in-progress-${VERSION}"
REPORT="${RELEASE_DIR}/rollback-report-${VERSION}.txt"
LOG="${RELEASE_DIR}/rollback-${VERSION}-$(date -u +%Y%m%dT%H%M%SZ)-$$.log"
COPY="${RELEASE_DIR}/rollback-${VERSION}.sh"
UNDO="${RELEASE_DIR}/undo-rollback-${VERSION}.sh"
PIN_HEAD="# Written by scripts/rollback.sh (the MANUAL rollback, database restored) for release ${VERSION}"

if [[ "$MODE" = undo ]]; then
    WHAT="UNDO OF THE ROLLBACK OF ${VERSION}"
    RERUN="bash $(printf %q "$UNDO")"
    # An undo started by hand from a refusal is re-run by hand: the undo file holds another dump.
    grep -qF -- " $(printf %q "$DUMP_FILE") " "$UNDO" 2>/dev/null \
        || RERUN="bash $(printf %q "$SELF") --undo ${VERSION} $(printf %q "$DUMP_FILE") $(printf %q "$SAVED_PIN")"
    # An undo is only good while its rollback is what production is running: after a newer release it would take
    # the database back past that release.
    # While a run is unfinished its record decides: it must be of the state this undo restores. Otherwise the pin does.
    unfinished=""
    if marker_current "$MARKER"; then unfinished="$(sed -n 2p "$MARKER")"; fi
    if { [[ -n "$unfinished" ]] && [[ "$unfinished" != "$DUMP_FILE" ]]; } \
        || { [[ -z "$unfinished" ]] && [[ "$(head -n 1 "$OVERRIDE_FILE" 2>/dev/null || true)" != "$PIN_HEAD" ]]; }; then
        echo "ERROR: UNDO REFUSED: production is no longer as the rollback of ${VERSION} left it, so this undo could" >&2
        echo "throw away newer data." >&2
        if [[ -n "$unfinished" ]]; then
            echo "A later run of the rollback did not finish. The state it saved is in ${unfinished}" >&2
            echo "To put back what that run saved: bash $(printf %q "$SELF") --undo ${VERSION} $(printf %q "$unfinished") $(printf %q "$(sed -n 3p "$MARKER")")" >&2
        elif [[ -f "$MARKER" ]]; then
            echo "A run did not finish, but the application has been started or replaced since." >&2
        fi
        echo "Nothing was stopped or changed. Nothing is deleted: the state it would have restored is in ${DUMP_FILE}" >&2
        echo "To go back to the older release: bash $(printf %q "$SELF") ${VERSION}" >&2
        compgen -G "${RELEASE_DIR}/.rollback-in-progress-*" >/dev/null \
            || echo "If the site is down: cd $(printf %q "$COMPOSE_DIR") && docker compose up -d --no-deps goldenhour-backend goldenhour-frontend" >&2
        exit 1
    fi
    [[ -f "$DUMP_FILE" ]] || { echo "ERROR: the saved dump is missing: ${DUMP_FILE}. Nothing was stopped or changed." >&2; exit 1; }
    [[ "$SAVED_PIN" = "-" ]] || [[ -f "$SAVED_PIN" ]] \
        || { echo "ERROR: the saved override file is missing: ${SAVED_PIN}. Nothing was stopped or changed." >&2; exit 1; }
else
    WHAT="ROLLBACK OF ${VERSION}"
    RERUN="bash $(printf %q "$SELF") ${VERSION}"
    MANIFEST="${RELEASE_DIR}/${VERSION}.json"
    [[ -f "$MANIFEST" ]] || { echo "ERROR: no manifest for ${VERSION} at ${MANIFEST}" >&2; echo "Run '$0' with no arguments to list what is available." >&2; exit 1; }
    BACKEND_IMAGE="$(field backend)"
    FRONTEND_IMAGE="$(field frontend)"
    SCHEMA_VERSION="$(field schema_version)"
    TAKEN_AT="$(field taken_at)"
    TAKEN_AT="${TAKEN_AT:-unknown}"
    DUMP_FILE="${RELEASE_DIR}/$(field dump)"
    # Advisory, unlike the digests below — it is read by a human off the banner and
    # only compared when recorded. Named explicitly so a manifest written by the window
    # where pre-release-backup.sh could not read the schema (see its header) reads
    # as "not recorded" rather than as a version.
    [[ -n "$SCHEMA_VERSION" ]] || SCHEMA_VERSION="not recorded"
    # Spelled as an explicit `if` rather than `A && B || C`. The old form was correct here, but
    # ShellCheck flags it (SC2015) because in general C also runs when A succeeded and B failed —
    # and this is the guard that decides whether a rollback may proceed, so it should not need that
    # argument made in its defence. It is also the guard the `field()` fix above made reachable.
    if [[ -z "$BACKEND_IMAGE" ]] || [[ -z "$FRONTEND_IMAGE" ]]; then
        echo "ERROR: manifest is missing image digests — cannot roll back safely." >&2
        exit 1
    fi
    [[ -f "$DUMP_FILE" ]] || { echo "ERROR: dump referenced by the manifest is missing: ${DUMP_FILE}" >&2; exit 1; }
fi
dump_complete "$DUMP_FILE" \
    || { echo "ERROR: ${DUMP_FILE} is damaged or incomplete — do NOT restore it. Nothing was stopped or changed." >&2; exit 1; }

# A stale marker is ignored, and said to be. Its dump is never deleted.
MARKER_WAS_CURRENT=false
STALE=""
if [[ -f "$MARKER" ]]; then
    if marker_current "$MARKER"; then
        MARKER_WAS_CURRENT=true
    else
        STALE="$(sed -n 2p "$MARKER")"
        echo "NOTE: an earlier run of ${VERSION} did not finish, but the application has been started or replaced since:"
        echo "its record is ignored. The state it pointed to is kept in ${STALE}"
    fi
fi

# --- Show the plan before doing any of it -------------------------------------
CURRENT_SCHEMA="$(docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -tAc \
    "$SCHEMA_VERSION_SQL" 2>/dev/null | tr -d '[:space:]' || echo unknown)"
if [[ "$MODE" = rollback ]]; then
    cat <<PLAN

────────────────────────────────────────────────────────────────────────
ROLLBACK PLAN — undoing release ${VERSION}
────────────────────────────────────────────────────────────────────────
  Captured:          ${TAKEN_AT}
  Restore dump:      ${DUMP_FILE}
                     ($(du -h "$DUMP_FILE" | cut -f1))
  Backend  ->        ${BACKEND_IMAGE}
  Frontend ->        ${FRONTEND_IMAGE}
  Schema:            ${CURRENT_SCHEMA} (now)  ->  ${SCHEMA_VERSION} (restored)

  DATA LOSS: everything written since ${TAKEN_AT} will be discarded —
  forecasts, recorded outcomes, user registrations, aurora history.

  The application is stopped first, so nothing is written after the safety dump
  of the CURRENT state; it stays down for that dump and the restore, and is
  started again if the run ends before the restore.
  nginx.conf and docker-compose.yml are not put back.
  Best run inside tmux or screen.
────────────────────────────────────────────────────────────────────────

PLAN
else
    DEPLOYED="$(grep -o '"release": *"[^"]*"' "$LEDGER" 2>/dev/null | head -1 | cut -d'"' -f4 || true)"
    cat <<PLAN

────────────────────────────────────────────────────────────────────────
UNDO PLAN — putting back the state from before the rollback of ${VERSION}
────────────────────────────────────────────────────────────────────────
  Restore dump:      ${DUMP_FILE}
                     (saved $(date -u -r "$DUMP_FILE" +%Y-%m-%dT%H:%M:%SZ))
  Image pin after:   $([[ "$SAVED_PIN" = "-" ]] && echo "removed (the images Compose resolves as :latest)" || echo "as it was: ${SAVED_PIN}")
  Schema now:        ${CURRENT_SCHEMA}
  Last deployed:     ${DEPLOYED:-unknown}

  DATA LOSS: everything now in the database, including everything written since
  that dump was saved, is replaced.

  The application is stopped first, so nothing is written after the safety dump
  of the CURRENT state; it stays down for that dump and the restore, and is
  started again if the run ends before the restore.
────────────────────────────────────────────────────────────────────────

PLAN
fi

read -r -p "Type the version (${VERSION}) to proceed, anything else to abort: " CONFIRM
[[ "$CONFIRM" = "$VERSION" ]] || { echo "Aborted. Nothing changed."; exit 0; }
exec </dev/null # nothing below may wait on the terminal

# --- One run at a time --------------------------------------------------------
# A dropped session no longer stops a run, so someone reconnecting and finding the site down must not start a
# second one beside it. The lock goes when the process (and anything it started) is gone.
if command -v flock >/dev/null 2>&1; then
    exec 9>"${RELEASE_DIR}/.rollback.lock"
    flock -n 9 || { echo "ERROR: a rollback or undo is already running. Nothing was changed. See where it is in ${RELEASE_DIR}/rollback-report-*.txt" >&2; exit 1; }
else
    echo "WARNING: flock is not installed: nothing stops a second run starting beside this one." >&2
fi

# --- How this run can end -------------------------------------------------------
# No way out from here may be silent. Whatever ends the run early (a failed command under `set -e`, a signal), the
# EXIT trap says what state the database and the site are in and what to run next. STAGE is empty while there is
# nothing to report.
STAGE=""
SAFETY=""
ORIGINAL=""
ORIGINAL_PIN="-"
EARLIER=""
REPLACED=""
UP_BEFORE=()
UNDO_WRITTEN=false
MARKER_WRITTEN=false
PRIOR=false
QDIR="$(printf %q "$COMPOSE_DIR")"
START="cd ${QDIR} && docker compose start goldenhour-backend goldenhour-frontend"
UP="cd ${QDIR} && docker compose up -d --no-deps goldenhour-backend goldenhour-frontend"
NOT_START="  Do not start the application containers by hand: an earlier run may have restored the database."
stage() { STAGE="$1"; note "${WHAT}: still running, stage: $1"; }
# An older dump that exists and is not the one in use: named, for information.
earlier() {
    if [[ -f "$1" ]] && [[ "$1" != "$ORIGINAL" ]] && [[ "$EARLIER" != *"$1"$'\n'* ]]; then
        EARLIER+="  An older dump also exists: $1"$'\n'
    fi
}
wait_healthy() {
    local _
    for _ in $(seq 1 30); do
        # Images from before the db-only `container` health group answer 404 there, so fall back to the
        # aggregate (a current image reaches the fallback only when the group fails, and then the
        # aggregate is DOWN too).
        if docker exec goldenhour-backend sh -c 'curl -sf http://localhost:8082/actuator/health/container || curl -sf http://localhost:8082/actuator/health' >/dev/null 2>&1; then
            return 0
        fi
        sleep 5
    done
    return 1
}
restored_text() {
    if [[ "$MODE" = undo ]]; then echo "the state saved before the rollback"; else echo "the state before ${VERSION}"; fi
}
saved_lines() {
    if [[ "$MODE" = undo ]]; then
        echo "  The state this undo replaced is saved in ${REPLACED}"
        [[ "$REPLACED" = "$SAFETY" ]] \
            || echo "  This run's safety dump (an earlier run may already have restored by then): ${SAFETY}"
        return 0
    fi
    echo "  This run's safety dump: ${SAFETY}"
    printf '%s' "$EARLIER"
    if [[ "$UNDO_WRITTEN" = true ]]; then
        echo "  To undo: bash $(printf %q "$UNDO")"
        echo "      (back to the database saved in ${ORIGINAL})"
    elif [[ "$ORIGINAL" != "$SAFETY" ]]; then
        echo "  The state before the first of these runs is saved in ${ORIGINAL}"
    fi
}
restore_marker() {
    if [[ -n "$MARKER_BEFORE" ]]; then printf '%s\n' "$MARKER_BEFORE" > "$MARKER"; else rm -f "$MARKER"; fi
}
# Ending before the restore: nothing has been changed, so the containers that were running are started again.
# shellcheck disable=SC2329  # called from the EXIT trap
put_back() {
    local lines=("" "${WHAT} STOPPED: nothing was changed." "  Database: unchanged by this run.")
    rm -f "${SAFETY}.partial" 2>/dev/null
    [[ "$MARKER_WRITTEN" != true ]] || restore_marker 2>/dev/null
    if [[ "$STAGE" = preparing ]]; then
        lines+=("  Site:     not touched.")
    elif [[ "${#UP_BEFORE[@]}" -eq 0 ]]; then
        lines+=("  Site:     the application was not running before this run, and has not been started.")
        if [[ "$PRIOR" = true ]] || [[ "$MODE" = undo ]]; then
            lines+=("$NOT_START")
        else
            [[ ! -f "$OVERRIDE_FILE" ]] || START="$UP"
            lines+=("  To start it: ${START}")
        fi
    else
        report "Nothing was changed. Starting the application again; this can take 3 minutes."
        # A stop cut off half way may still be finishing: wait for it, or it lands after the start.
        [[ "$STAGE" != stopping ]] || docker compose stop goldenhour-backend goldenhour-frontend >>"$LOG" 2>&1
        if ! docker compose start "${UP_BEFORE[@]}" >>"$LOG" 2>&1; then
            lines+=("  Site:     DOWN: the containers that were running could NOT be started again."
                "  Start:    cd ${QDIR} && docker compose start ${UP_BEFORE[*]}")
        elif [[ "${UP_BEFORE[0]}" != goldenhour-backend ]]; then
            lines+=("  Site:     ${UP_BEFORE[*]} started again; the backend was not running before this run.")
        elif wait_healthy; then
            lines+=("  Site:     the containers that were running have been started again and healthy.")
        else
            lines+=("  Site:     the containers that were running were started again, but are NOT healthy yet."
                "  Check:    cd ${QDIR} && docker compose logs goldenhour-backend")
        fi
    fi
    lines+=("  Next:     ${RERUN}")
    report "${lines[@]}"
}
# shellcheck disable=SC2329  # called from the EXIT trap
report_unfinished() {
    trap '' INT # a second Ctrl-C must not cut a restart, or the report, short
    [[ -n "$STAGE" ]] || return 0
    set +e
    local lines=("" "${WHAT} DID NOT FINISH.") now
    # The signal can arrive between writing (or removing) the pin and noting the stage: go by the file.
    if [[ "$STAGE" = restored ]]; then
        if [[ "$MODE" = rollback ]]; then
            [[ "$(head -n 1 "$OVERRIDE_FILE" 2>/dev/null)" != "$PIN_HEAD" ]] || STAGE=checking
        elif [[ "$SAVED_PIN" = "-" ]]; then
            [[ -f "$OVERRIDE_FILE" ]] || STAGE=pinned
        elif cmp -s "$SAVED_PIN" "$OVERRIDE_FILE"; then
            STAGE=pinned
        fi
    fi
    case "$STAGE" in
        preparing | stopping | dumping)
            put_back
            return 0 ;;
        restoring)
            lines+=("  Database: UNKNOWN. The restore was interrupted; it is one transaction, so it is either"
                "            unchanged or fully restored."
                "  Site:     DOWN (application containers stopped). Do not start them by hand."
                "  Next:     ${RERUN}") ;;
        restored)
            lines+=("  Database: RESTORED to $(restored_text)."
                "  Site:     DOWN (application containers stopped)."
                "  Images:   NOT pinned to match it. Do not run 'docker compose up' now."
                "  Check:    ls -ld ${QDIR}; df -h ${QDIR}   (is it writable, is the disk full?)"
                "  Next:     ${RERUN}") ;;
        checking)
            lines+=("  Database: RESTORED; its schema version has NOT been checked."
                "  Site:     DOWN (application containers stopped). Production is pinned to the previous images."
                "  Next:     ${RERUN}") ;;
        started)
            lines+=("  Database: RESTORED to $(restored_text)."
                "  Site:     started; its health was NOT confirmed."
                "  Check:    cd ${QDIR} && docker compose ps") ;;
        pinned)
            # A failed 'up' may have made a new container and never started it: nothing has run, so the record
            # of this run still holds.
            if [[ -f "$MARKER" ]]; then
                now="$(container_stamp)"
                [[ "$now" != *" 0001-01-01T00:00:00Z" ]] || printf '%s\n' "$(sed "4s/.*/$now/" "$MARKER")" > "$MARKER"
            fi
            lines+=("  Database: RESTORED to $(restored_text)."
                "  Site:     DOWN or partly started.")
            if [[ -f "$OVERRIDE_FILE" ]]; then
                lines+=("  Images:   the image pin matches the database.")
            else
                lines+=("  Images:   not pinned (Compose resolves :latest, as before the rollback).")
            fi
            lines+=("  Next:     ${UP}") ;;
    esac
    lines+=("$(saved_lines)")
    report "${lines[@]}"
}
trap report_unfinished EXIT
STAGE=preparing
: > "$LOG"

# --- What was here before -----------------------------------------------------
# An unfinished run of any version means the database may already be restored: `docker compose start` would then
# start the BAD release's containers against it, so it is never advised. A pinned site is started with `up`.
if compgen -G "${RELEASE_DIR}/.rollback-in-progress-*" >/dev/null; then PRIOR=true; fi
MARKER_BEFORE="$(cat "$MARKER" 2>/dev/null || true)"
for service in goldenhour-backend goldenhour-frontend; do
    [[ "$(docker inspect --format='{{.State.Running}}' "$service" 2>/dev/null || true)" != true ]] \
        || UP_BEFORE+=("$service")
done

# A lost terminal must not kill the script on its next write, and from here on a dropped session (HUP) must not
# stop it half way: Ctrl-C and TERM still do. Child output goes to the log, so no child depends on the terminal.
trap '' PIPE HUP

# --- 1. Stop the app, leaving the database up ---------------------------------
# Before the safety dump, so that nothing is written between the dump and the restore. The restore drops the
# schema, which would also wait on the backend's connections.
say "==> Stopping application containers (database stays up)"
cd "$COMPOSE_DIR"
stage stopping
if ! docker compose stop goldenhour-backend goldenhour-frontend >>"$LOG" 2>&1; then
    show_log
    exit 1
fi

# --- 2. Safety dump of where we are now ---------------------------------------
STAMP="$(date -u +%Y%m%dT%H%M%SZ)-$$"
KIND=""
[[ "$MODE" = rollback ]] || KIND="undo-"
SAFETY="${RELEASE_DIR}/goldenhour_pre-rollback-${VERSION}-${KIND}${STAMP}.sql.gz"
say "==> Dumping current state: ${SAFETY}"
stage dumping
if ! docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" --lock-wait-timeout=60s \
        --clean --if-exists --no-owner --no-privileges 2>>"$LOG" | gzip > "${SAFETY}.partial" \
    || ! dump_complete "${SAFETY}.partial"; then
    show_log
    lines=("ERROR: the safety dump of the current state failed or is incomplete — refusing to continue.")
    if grep -qE 'lock timeout|statement timeout' "$LOG"; then lines+=("$LOCK_CAUSE"); fi
    report "${lines[@]}"
    exit 1
fi
mv "${SAFETY}.partial" "$SAFETY"
say "    ok ($(du -h "$SAFETY" | cut -f1))"

# --- 3. What an undo of THIS rollback puts back ---------------------------------
# The dump and the pin as they were, kept as a pair. While an unfinished run of this version still counts, the
# pair is that run's (this run's dump may be of a half-done state); otherwise it is this run's.
if [[ "$MODE" = rollback ]]; then
    if [[ "$MARKER_WAS_CURRENT" = true ]] && [[ -f "$(sed -n 2p "$MARKER")" ]]; then
        ORIGINAL="$(sed -n 2p "$MARKER")"
        ORIGINAL_PIN="$(sed -n 3p "$MARKER")"
    else
        ORIGINAL="$SAFETY"
        if [[ -f "$OVERRIDE_FILE" ]]; then
            ORIGINAL_PIN="${RELEASE_DIR}/goldenhour_pre-rollback-${VERSION}-${STAMP}.override.yml"
            cp "$OVERRIDE_FILE" "$ORIGINAL_PIN"
        fi
    fi
    for other in "${RELEASE_DIR}"/.rollback-in-progress-*; do
        [[ ! -f "$other" ]] || [[ "$other" = "$MARKER" ]] || earlier "$(sed -n 2p "$other")"
    done
    earlier "$STALE"
    # The pin that was there before ORIGINAL names the state an earlier rollback replaced. Only ever read a file:
    # the pin may be "-", which sed would take to mean the terminal.
    [[ ! -f "$ORIGINAL_PIN" ]] \
        || earlier "$(sed -n "s|^# State before the rollback of ${VERSION}: ||p" "$ORIGINAL_PIN")"
    # The undo runs a copy of this script, so it has the same checks and cannot drift from it.
    [[ "$SELF" -ef "$COPY" ]] || cp "$SELF" "$COPY"
else
    # What the first run of this undo to reach the restore replaced; a later run's dump is of what it left.
    [[ "$MARKER_WAS_CURRENT" != true ]] || REPLACED="$(sed -n 5p "$MARKER")"
    [[ -f "$REPLACED" ]] || REPLACED="$SAFETY"
fi

# --- 4. Restore -----------------------------------------------------------------
say "==> Restoring ${DUMP_FILE}"
NOW="$(container_stamp)"
MARKER_WRITTEN=true
if [[ "$MODE" = rollback ]]; then
    printf '%s\n%s\n%s\n%s\n' "$VERSION" "$ORIGINAL" "$ORIGINAL_PIN" "$NOW" > "$MARKER"
else
    printf '%s\n%s\n%s\n%s\n%s\n' "$VERSION" "$DUMP_FILE" "$SAVED_PIN" "$NOW" "$REPLACED" > "$MARKER"
fi
stage restoring
# ON_ERROR_STOP, and COMMIT sent only after the whole dump:
#   Without ON_ERROR_STOP, psql reports success having skipped every statement it
#   could not apply, and would go on to commit half a database.
#   NOT --single-transaction: psql then commits whatever it has when its input
#   simply ends, so a cut stream (gunzip killed, Ctrl-C, a dropped session) left
#   a part-restored database. Here a cut stream never reaches COMMIT.
set +e
{ printf '%s\n' "$SQL_BEFORE"; gunzip -c "$DUMP_FILE" 2>>"$LOG" && printf '%s\n' "$SQL_AFTER"; } \
    | docker exec -i "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 2>>"$LOG" \
    | grep -F "$COMMIT_MARK" >/dev/null
RC=("${PIPESTATUS[@]}")
set -e
if [[ "${RC[2]}" -ne 0 ]]; then
    show_log
    # COMMIT was not confirmed. "Unchanged" is proven only if COMMIT was never sent (the stream feeding psql
    # failed) or the server refused a statement (psql exit 3). Anything else may have dropped around COMMIT.
    if [[ "${RC[0]}" -ne 0 ]] || [[ "${RC[1]}" -eq 3 ]]; then
        # Nothing was restored by this run, so the marker goes back to what it was before it.
        restore_marker
        lines=("" "ERROR: ${WHAT}: the restore failed and was not committed (details in ${LOG})."
            "  Site:     DOWN (application containers stopped).")
        if grep -q 'lock timeout' "$LOG"; then lines+=("$LOCK_CAUSE"); fi
        if [[ "$MODE" = undo ]]; then
            lines+=("  Database: unchanged by this run." "  Next:     ${RERUN}")
            # Not after an unfinished run: the database may be restored, and the pin name other images.
            [[ "$MARKER_WAS_CURRENT" = true ]] || [[ "$(head -n 1 "$OVERRIDE_FILE" 2>/dev/null)" != "$PIN_HEAD" ]] \
                || lines+=("            or restart what was running before: ${UP}")
        elif [[ "$PRIOR" = true ]]; then
            lines+=("  Database: unchanged by this run; an earlier run may already have restored it."
                "$NOT_START" "  Next:     ${RERUN}")
        elif [[ -f "$OVERRIDE_FILE" ]]; then
            lines+=("  Database: unchanged. Production is still pinned as it was." "  Next:     ${UP}")
        else
            lines+=("  Database: unchanged. Production is still on the bad release." "  Next:     ${START}")
        fi
    else
        lines=("" "ERROR: ${WHAT}: the restore ended without confirming its COMMIT (details in ${LOG})."
            "  Database: UNKNOWN. It is one transaction, so it is either unchanged or fully restored."
            "  Site:     DOWN (application containers stopped). Do not start them by hand."
            "  Next:     ${RERUN}")
    fi
    # ORIGINAL differs only in a rollback that kept an earlier run's state. No undo file may exist yet to offer it.
    if [[ "$MODE" = rollback ]] && [[ "$ORIGINAL" != "$SAFETY" ]]; then
        lines+=("  If that fails again, to put back the state before the first of these runs:"
            "            bash $(printf %q "$COPY") --undo ${VERSION} $(printf %q "$ORIGINAL") $(printf %q "$ORIGINAL_PIN")")
    fi
    lines+=("  This run's safety dump: ${SAFETY}")
    report "${lines[@]}"
    STAGE=""
    exit 1
fi
stage restored
# Only now: until the restore is confirmed, an earlier run's undo file stays as it is.
if [[ "$MODE" = rollback ]]; then
    {
        echo '#!/bin/bash'
        echo "# Undo of the rollback of ${VERSION}: back to the database saved in ${ORIGINAL}"
        printf 'export BACKUP_DIR=%q COMPOSE_DIR=%q PG_CONTAINER=%q PG_DB=%q PG_USER=%q DEPLOYED_IMAGES_LEDGER=%q\n' \
            "$BACKUP_DIR" "$COMPOSE_DIR" "$PG_CONTAINER" "$PG_DB" "$PG_USER" "$LEDGER"
        printf 'exec bash %q --undo %q %q %q\n' "$COPY" "$VERSION" "$ORIGINAL" "$ORIGINAL_PIN"
    } > "${UNDO}.partial"
    mv "${UNDO}.partial" "$UNDO"
    UNDO_WRITTEN=true
fi

# --- 5. The image pin that matches the restored database ------------------------
# Written as soon as the database is restored, before anything else can fail: from here a bare
# `docker compose up` starts the build that belongs to this database.
# Written as a compose override so the real docker-compose.yml is untouched.
# A rollback's pin stays on disk deliberately: while it exists, production is pinned to the
# rolled-back build and a stray `docker compose up` cannot silently restore the
# broken release. Delete it when you fix forward.
if [[ "$MODE" = undo ]]; then
    if [[ "$SAVED_PIN" = "-" ]]; then
        rm -f "$OVERRIDE_FILE"
    else
        cp "$SAVED_PIN" "${OVERRIDE_FILE}.partial"
        chmod 644 "${OVERRIDE_FILE}.partial" # Compose's file, not a secret
        mv "${OVERRIDE_FILE}.partial" "$OVERRIDE_FILE"
    fi
    stage pinned
else
    cat > "${OVERRIDE_FILE}.partial" <<OVERRIDE
${PIN_HEAD}
# at $(date -u +%Y-%m-%dT%H:%M:%SZ). Production is pinned to the build that preceded ${VERSION}.
# DELETE THIS FILE when rolling forward again; a bare 'docker compose up' without it
# resolves :latest, which is the bad release.
# State before the rollback of ${VERSION}: ${ORIGINAL}
services:
  goldenhour-backend:
    image: ${BACKEND_IMAGE}
  goldenhour-frontend:
    image: ${FRONTEND_IMAGE}
OVERRIDE
    chmod 644 "${OVERRIDE_FILE}.partial"
    mv "${OVERRIDE_FILE}.partial" "$OVERRIDE_FILE"
    stage checking

    # --- 6. Start, only against a schema that is known to match -----------------
    RESTORED_SCHEMA=""
    for attempt in 1 2 3 4 5; do
        RESTORED_SCHEMA="$(docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -tAc \
            "$SCHEMA_VERSION_SQL" 2>>"$LOG" | tr -d '[:space:]')" || RESTORED_SCHEMA=""
        [[ -z "$RESTORED_SCHEMA" ]] || break
        [[ "$attempt" -eq 5 ]] || sleep 3
    done
    say "    schema now at ${RESTORED_SCHEMA:-(could not be read)} (expected ${SCHEMA_VERSION})"
    REFUSAL=""
    if [[ -z "$RESTORED_SCHEMA" ]]; then
        REFUSAL="the restored schema version could not be read"
    else
        case "$SCHEMA_VERSION" in
            "not recorded"|unknown|none) ;; # nothing to compare with: the restore and the digests are one pair
            "$RESTORED_SCHEMA") ;;
            *)
                if [[ "${ACCEPT_SCHEMA:-}" = "$RESTORED_SCHEMA" ]]; then
                    say "    accepted by ACCEPT_SCHEMA=${ACCEPT_SCHEMA}"
                else
                    REFUSAL="the restored schema is ${RESTORED_SCHEMA}, but the manifest recorded ${SCHEMA_VERSION}"
                fi ;;
        esac
    fi
    if [[ -n "$REFUSAL" ]]; then
        lines=("" "ROLLBACK OF ${VERSION} STOPPED BEFORE STARTING THE APPLICATION: ${REFUSAL}."
            "  Database: RESTORED from ${DUMP_FILE}"
            "  Site:     DOWN (application containers stopped). Production is pinned to the previous images."
            "  Check:    docker exec ${PG_CONTAINER} psql -U ${PG_USER} -d ${PG_DB} -c \"SELECT version, success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 5\""
            "  Next:     ${RERUN}   (restores again and re-checks)")
        if [[ -n "$RESTORED_SCHEMA" ]]; then
            lines+=("            If the check shows ${RESTORED_SCHEMA} is right and the manifest is wrong:"
                "            ACCEPT_SCHEMA=${RESTORED_SCHEMA} ${RERUN}")
        fi
        lines+=("$(saved_lines)")
        report "${lines[@]}"
        STAGE=""
        exit 1
    fi
    stage pinned
fi

say "==> Starting the application"
FILES=(-f docker-compose.yml)
[[ ! -f "$OVERRIDE_FILE" ]] || FILES+=(-f "$OVERRIDE_FILE")
if ! docker compose "${FILES[@]}" up -d --no-deps goldenhour-backend goldenhour-frontend >>"$LOG" 2>&1; then
    show_log
    exit 1
fi

# The application has been started against this database, healthy or not: no run is unfinished any more.
rm -f "${RELEASE_DIR}"/.rollback-in-progress-*
stage started

# --- 7. Confirm it came back ----------------------------------------------------
say "==> Waiting for backend health"
healthy=false
! wait_healthy || healthy=true

NAME=ROLLBACK
[[ "$MODE" = rollback ]] || NAME=UNDO
if [[ "$healthy" = true ]]; then
    TITLE="${NAME} COMPLETE — backend healthy"
else
    TITLE="${NAME} APPLIED — BACKEND NOT HEALTHY, check: cd ${QDIR} && docker compose logs goldenhour-backend"
fi
if [[ "$MODE" = rollback ]]; then
    DONE_TEXT="
────────────────────────────────────────────────────────────────────────
${TITLE}
────────────────────────────────────────────────────────────────────────
  Running:     ${BACKEND_IMAGE}
  Schema:      ${RESTORED_SCHEMA}
  Production is PINNED by ${OVERRIDE_FILE}.
  When you fix forward, delete it:  rm $(printf %q "$OVERRIDE_FILE")

$(saved_lines)
────────────────────────────────────────────────────────────────────────
"
else
    DONE_TEXT="
────────────────────────────────────────────────────────────────────────
${TITLE}
────────────────────────────────────────────────────────────────────────
  Database:    restored from ${DUMP_FILE}
  Image pin:   $([[ -f "$OVERRIDE_FILE" ]] && head -n 1 "$OVERRIDE_FILE" || echo "none (:latest)")
  Running the rollback again goes back to the older release.
$(saved_lines)
────────────────────────────────────────────────────────────────────────
"
fi
note "$DONE_TEXT"
say "$DONE_TEXT"
STAGE=""
[[ "$healthy" = true ]]
