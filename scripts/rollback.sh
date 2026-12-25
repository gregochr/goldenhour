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
#   1. dumps the CURRENT state first, so the rollback is itself reversible
#   2. restores the pre-release dump
#   3. starts the exact image digests that were running before
#
# Step 3 uses digests rather than :latest, because after a bad release :latest
# is the bad release. The pin is written as soon as the restore succeeds, and the
# old images are started only if the restored schema version can be read and
# matches the manifest's (when the manifest recorded one). Once the containers
# are stopped, every early exit says what state the database and the site are in
# and what to run next, on the terminal and in
# pre-release/rollback-report-<version>.txt (an SSH session can drop).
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
#
# Best run inside tmux or screen. A dropped session does not stop it once the containers are stopped (HUP is
# ignored from there on), only one run can work at a time, and it says where it is in the report file. Command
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
RELEASE_DIR="${BACKUP_DIR}/pre-release"
COMPOSE_DIR="${COMPOSE_DIR:-${HOME}/goldenhour}"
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

# Output that must survive a dropped SSH session is written to a file first. Nothing secret goes in the report.
note() { { date -u +%Y-%m-%dT%H:%M:%SZ; printf '%s\n' "$@"; } >> "$REPORT" 2>/dev/null || true; }
report() { note "$@"; printf '%s\n' "$@" >&2 2>/dev/null || true; }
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
MODE=rollback
if [[ "$1" = "--undo" ]]; then
    [[ $# -eq 4 ]] || { echo "Usage: $0 --undo <version> <saved dump> <saved override|->" >&2; exit 2; }
    MODE=undo
    VERSION="$2"
    DUMP_FILE="$3"
    SAVED_PIN="$4"
    WHAT="UNDO OF THE ROLLBACK OF ${VERSION}"
    RERUN="bash ${RELEASE_DIR}/undo-rollback-${VERSION}.sh"
    [[ -f "$DUMP_FILE" ]] || { echo "ERROR: the saved dump is missing: ${DUMP_FILE}. Nothing was stopped or changed." >&2; exit 1; }
    [[ "$SAVED_PIN" = "-" ]] || [[ -f "$SAVED_PIN" ]] \
        || { echo "ERROR: the saved override file is missing: ${SAVED_PIN}. Nothing was stopped or changed." >&2; exit 1; }
else
    VERSION="$1"
    WHAT="ROLLBACK OF ${VERSION}"
    RERUN="$0 ${VERSION}"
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

MARKER="${RELEASE_DIR}/.rollback-in-progress"
REPORT="${RELEASE_DIR}/rollback-report-${VERSION}.txt"
LOG="${RELEASE_DIR}/rollback-${VERSION}-$(date -u +%Y%m%dT%H%M%SZ)-$$.log"
COPY="${RELEASE_DIR}/rollback-${VERSION}.sh"
UNDO="${RELEASE_DIR}/undo-rollback-${VERSION}.sh"

# --- Show the plan before doing any of it -------------------------------------
if [[ "$MODE" = rollback ]]; then
    CURRENT_SCHEMA="$(docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -tAc \
        "$SCHEMA_VERSION_SQL" 2>/dev/null | tr -d '[:space:]' || echo unknown)"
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

  A dump of the CURRENT state is taken first, so this is reversible. Anything
  saved between that dump and the containers stopping is in neither copy.
  Best run inside tmux or screen.
────────────────────────────────────────────────────────────────────────

PLAN
else
    cat <<PLAN

────────────────────────────────────────────────────────────────────────
UNDO PLAN — putting back the state from before the rollback of ${VERSION}
────────────────────────────────────────────────────────────────────────
  Restore dump:      ${DUMP_FILE}
                     (saved $(date -u -r "$DUMP_FILE" +%Y-%m-%dT%H:%M:%SZ))
  Image pin after:   $([[ "$SAVED_PIN" = "-" ]] && echo "removed (the images Compose resolves as :latest)" || echo "as it was: ${SAVED_PIN}")

  DATA LOSS: everything now in the database, including everything written since
  that dump was saved, is replaced.

  A dump of the CURRENT state is taken first, so this too is reversible. Anything
  saved between that dump and the containers stopping is in neither copy.
────────────────────────────────────────────────────────────────────────

PLAN
fi

read -r -p "Type the version (${VERSION}) to proceed, anything else to abort: " CONFIRM
[[ "$CONFIRM" = "$VERSION" ]] || { echo "Aborted. Nothing changed."; exit 0; }

# --- One run at a time --------------------------------------------------------
# A dropped session no longer stops a run, so someone reconnecting and finding the site down must not start a
# second one beside it. The lock goes when the process (and anything it started) is gone.
if command -v flock >/dev/null 2>&1; then
    exec 9>"${RELEASE_DIR}/.rollback.lock"
    flock -n 9 || { echo "ERROR: a rollback or undo is already running. See where it is in ${RELEASE_DIR}/rollback-report-*.txt" >&2; exit 1; }
fi
( umask 077; : > "$LOG" )

# --- What was here before -----------------------------------------------------
# A marker for this version (a run got as far as the restore and has not finished), or a pin this script wrote,
# means the database may already be restored: `docker compose start` would then restart the BAD release's
# containers against it, so it is never advised. An auto-rollback's pin changed no data.
PRIOR=false
if [[ -f "$MARKER" ]] && [[ "$(sed -n 1p "$MARKER")" = "$VERSION" ]]; then PRIOR=true; fi
if head -n 1 "$OVERRIDE_FILE" 2>/dev/null | grep -q 'scripts/rollback\.sh'; then PRIOR=true; fi
UP="cd ${COMPOSE_DIR} && docker compose up -d --no-deps goldenhour-backend goldenhour-frontend"
NOT_START="  Do not start the application containers by hand: an earlier run may have restored the database."

# --- 1. Safety dump of where we are now ---------------------------------------
STAMP="$(date -u +%Y%m%dT%H%M%SZ)-$$"
KIND=""
[[ "$MODE" = rollback ]] || KIND="undo-"
SAFETY="${RELEASE_DIR}/goldenhour_pre-rollback-${VERSION}-${KIND}${STAMP}.sql.gz"
say "==> Dumping current state first: ${SAFETY}"
note "${WHAT}: still running, stage: safety dump"
if ! docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" \
        --clean --if-exists --no-owner --no-privileges 2>>"$LOG" | gzip > "${SAFETY}.partial" \
    || ! dump_complete "${SAFETY}.partial"; then
    rm -f "${SAFETY}.partial"
    show_log
    report "ERROR: the safety dump of the current state failed or is incomplete — refusing to continue." \
        "  Nothing was stopped or changed."
    exit 1
fi
mv "${SAFETY}.partial" "$SAFETY"
say "    ok ($(du -h "$SAFETY" | cut -f1))"

# --- 2. What an undo of THIS rollback puts back ---------------------------------
# The dump and the pin as they were, kept as a pair. While a marker for this version exists the pair is the first
# run's (this run's dump may be of a half-done state); after a run has finished, it is this run's.
ORIGINAL=""
ORIGINAL_PIN="-"
EARLIER=""
if [[ "$MODE" = rollback ]]; then
    if [[ -f "$MARKER" ]] && [[ "$(sed -n 1p "$MARKER")" = "$VERSION" ]] && [[ -f "$(sed -n 2p "$MARKER")" ]]; then
        ORIGINAL="$(sed -n 2p "$MARKER")"
        ORIGINAL_PIN="$(sed -n 3p "$MARKER")"
    else
        ORIGINAL="$SAFETY"
        if [[ -f "$OVERRIDE_FILE" ]]; then
            ORIGINAL_PIN="${RELEASE_DIR}/goldenhour_pre-rollback-${VERSION}-${STAMP}.override.yml"
            cp "$OVERRIDE_FILE" "$ORIGINAL_PIN"
            EARLIER="$(sed -n "s|^# State before the rollback of ${VERSION}: ||p" "$OVERRIDE_FILE")"
        fi
    fi
    # The undo runs a copy of this script, so it has the same checks and cannot drift from it.
    [[ "$0" -ef "$COPY" ]] || cp "$0" "$COPY"
    {
        echo '#!/bin/bash'
        echo "# Undo of the rollback of ${VERSION}: back to the state saved just before it."
        printf 'export BACKUP_DIR=%q COMPOSE_DIR=%q PG_CONTAINER=%q PG_DB=%q PG_USER=%q\n' \
            "$BACKUP_DIR" "$COMPOSE_DIR" "$PG_CONTAINER" "$PG_DB" "$PG_USER"
        printf 'exec bash %q --undo %q %q %q\n' "$COPY" "$VERSION" "$ORIGINAL" "$ORIGINAL_PIN"
    } > "$UNDO"
fi

# From here the application is stopped, so no way out of this script may be silent. Whatever ends it early (a
# failed command under `set -e`, a signal), the EXIT trap says what state the database and the site are in and
# what to run next. STAGE is empty while there is nothing to report.
STAGE=""
stage() { STAGE="$1"; note "${WHAT}: still running, stage: $1"; }
restored_text() {
    if [[ "$MODE" = undo ]]; then echo "the state saved before the rollback"; else echo "the state before ${VERSION}"; fi
}
saved_lines() {
    if [[ "$MODE" = undo ]]; then
        echo "  The state this undo replaced is saved in ${SAFETY}"
    else
        echo "  The state before this rollback is saved in ${ORIGINAL}"
        [[ -z "$EARLIER" ]] || echo "  An earlier run's saved state: ${EARLIER}"
        echo "  To undo: bash ${UNDO}"
    fi
}
# shellcheck disable=SC2329  # called from the EXIT trap
report_unfinished() {
    [[ -n "$STAGE" ]] || return 0
    set +e
    local lines=("" "${WHAT} DID NOT FINISH.")
    case "$STAGE" in
        stopping)
            lines+=("  Database: unchanged by this run."
                "  Site:     may be DOWN (stopping the application containers failed part way).")
            if [[ "$PRIOR" = true ]] || [[ "$MODE" = undo ]]; then
                lines+=("$NOT_START" "  Next:     ${RERUN}")
            elif [[ -f "$OVERRIDE_FILE" ]]; then
                lines+=("  Next:     ${UP}" "            restarts the pinned build; then run ${RERUN} again.")
            else
                lines+=("  Next:     cd ${COMPOSE_DIR} && docker compose start goldenhour-backend goldenhour-frontend"
                    "            brings the current release back; then run ${RERUN} again.")
            fi
            report "${lines[@]}"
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
                "  Next:     fix the error above (is ${COMPOSE_DIR} writable, is the disk full?), then ${RERUN}") ;;
        checking)
            lines+=("  Database: RESTORED; its schema version has NOT been checked."
                "  Site:     DOWN (application containers stopped). Production is pinned to the previous images."
                "  Next:     ${RERUN}") ;;
        pinned)
            lines+=("  Database: RESTORED to $(restored_text)."
                "  Site:     DOWN or partly started. The image pin matches the database."
                "  Next:     ${UP}") ;;
    esac
    lines+=("$(saved_lines)")
    report "${lines[@]}"
}
trap report_unfinished EXIT
# A lost terminal must not kill the script on its next write, and from here on a dropped session (HUP) must not
# stop it half way: Ctrl-C and TERM still do. Child output goes to the log, so no child depends on the terminal.
trap '' PIPE HUP

# --- 3. Stop the app, leaving the database up ---------------------------------
# The restore drops the schema, which would wait on the backend's connections.
say "==> Stopping application containers (database stays up)"
cd "$COMPOSE_DIR"
stage stopping
if ! docker compose stop goldenhour-backend goldenhour-frontend >>"$LOG" 2>&1; then
    show_log
    exit 1
fi

# --- 4. Restore -----------------------------------------------------------------
say "==> Restoring ${DUMP_FILE}"
if [[ "$MODE" = rollback ]]; then
    printf '%s\n%s\n%s\n' "$VERSION" "$ORIGINAL" "$ORIGINAL_PIN" > "$MARKER"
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
        lines=("" "ERROR: ${WHAT}: the restore failed and was not committed (details in ${LOG})."
            "  Site:     DOWN (application containers stopped).")
        if grep -q 'lock timeout' "$LOG"; then
            lines+=("  Cause:    another session held a lock for 60 s (a manual psql, or the nightly backup). Close it.")
        fi
        if [[ "$MODE" = undo ]]; then
            lines+=("  Database: unchanged by this run." "  Next:     ${RERUN}")
            [[ ! -f "$OVERRIDE_FILE" ]] || lines+=("            or restart what was running before: ${UP}")
        elif [[ "$PRIOR" = true ]]; then
            lines+=("  Database: unchanged by this run; an earlier run may already have restored it."
                "$NOT_START" "  Next:     ${RERUN}")
        else
            rm -f "$MARKER"
            if [[ -f "$OVERRIDE_FILE" ]]; then
                lines+=("  Database: unchanged. Production is still pinned as it was." "  Next:     ${UP}")
            else
                lines+=("  Database: unchanged. Production is still on the bad release."
                    "  Next:     cd ${COMPOSE_DIR} && docker compose start goldenhour-backend goldenhour-frontend")
            fi
        fi
    else
        lines=("" "ERROR: ${WHAT}: the restore ended without confirming its COMMIT (details in ${LOG})."
            "  Database: UNKNOWN. It is one transaction, so it is either unchanged or fully restored."
            "  Site:     DOWN (application containers stopped). Do not start them by hand."
            "  Next:     ${RERUN}")
    fi
    report "${lines[@]}"
    STAGE=""
    exit 1
fi
stage restored

# --- 5. The image pin that matches the restored database ------------------------
# Written as soon as the database is restored, before anything else can fail: from here a bare
# `docker compose up` starts the build that belongs to this database.
# Written as a compose override so the real docker-compose.yml is untouched.
# A rollback's pin stays on disk deliberately: while it exists, production is pinned to the
# rolled-back build and a stray `docker compose up` cannot silently restore the
# broken release. Delete it when you fix forward.
if [[ "$MODE" = undo ]]; then
    # The state is what it was before the rollback: no longer part way through one.
    rm -f "$MARKER"
    if [[ "$SAVED_PIN" = "-" ]]; then
        rm -f "$OVERRIDE_FILE"
    else
        cp "$SAVED_PIN" "${OVERRIDE_FILE}.partial"
        mv "${OVERRIDE_FILE}.partial" "$OVERRIDE_FILE"
    fi
    stage pinned
else
    cat > "${OVERRIDE_FILE}.partial" <<OVERRIDE
# Written by scripts/rollback.sh (the MANUAL rollback, database restored) for release ${VERSION}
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

# --- 7. Confirm it came back ----------------------------------------------------
say "==> Waiting for backend health"
healthy=false
for _ in $(seq 1 30); do
    # Images from before the db-only `container` health group answer 404 there, so fall back to the
    # aggregate (a current image reaches the fallback only when the group fails, and then the
    # aggregate is DOWN too).
    if docker exec goldenhour-backend sh -c 'curl -sf http://localhost:8082/actuator/health/container || curl -sf http://localhost:8082/actuator/health' >/dev/null 2>&1; then
        healthy=true; break
    fi
    sleep 5
done

STAGE=""
NAME=ROLLBACK
[[ "$MODE" = rollback ]] || NAME=UNDO
if [[ "$healthy" = true ]]; then
    [[ "$MODE" = undo ]] || rm -f "$MARKER"
    TITLE="${NAME} COMPLETE — backend healthy"
else
    TITLE="${NAME} APPLIED — BACKEND NOT HEALTHY, check: docker compose logs goldenhour-backend"
fi
EARLIER_LINE=""
[[ -z "$EARLIER" ]] || EARLIER_LINE="  An earlier run's saved state: ${EARLIER}"
if [[ "$MODE" = rollback ]]; then
    DONE_TEXT="
────────────────────────────────────────────────────────────────────────
${TITLE}
────────────────────────────────────────────────────────────────────────
  Running:     ${BACKEND_IMAGE}
  Schema:      ${RESTORED_SCHEMA}
  Undo this:   bash ${UNDO}
               (back to the database saved in ${ORIGINAL} and the image pin as it was then)
${EARLIER_LINE}
  Production is PINNED by ${OVERRIDE_FILE}.
  When you fix forward, delete it or the pin will outlive the problem:
      rm ${OVERRIDE_FILE}
────────────────────────────────────────────────────────────────────────
"
else
    DONE_TEXT="
────────────────────────────────────────────────────────────────────────
${TITLE}
────────────────────────────────────────────────────────────────────────
  Database:    restored from ${DUMP_FILE}
  Image pin:   $([[ -f "$OVERRIDE_FILE" ]] && head -n 1 "$OVERRIDE_FILE" || echo "none (:latest)")
  The state this undo replaced is saved in ${SAFETY}
  To put it back: bash ${COPY} --undo ${VERSION} ${SAFETY} -
────────────────────────────────────────────────────────────────────────
"
fi
note "$DONE_TEXT"
say "$DONE_TEXT"
[[ "$healthy" = true ]]
