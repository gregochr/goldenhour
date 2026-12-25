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
# The restore, as SQL around the dump. The first part replaces the schema (inside the same transaction); the
# second is sent only if gunzip read the whole dump. The marker row is how the script knows COMMIT happened.
COMMIT_MARK="goldenhour-restore-committed"
SQL_BEFORE="BEGIN;
DROP SCHEMA public CASCADE;
CREATE SCHEMA public AUTHORIZATION pg_database_owner;
GRANT USAGE ON SCHEMA public TO PUBLIC;
COMMENT ON SCHEMA public IS 'standard public schema';"
SQL_AFTER="COMMIT;
SELECT '${COMMIT_MARK}';"

# Output that must survive a dropped SSH session is written to a file first. Nothing secret goes in it.
report() {
    { date -u +%Y-%m-%dT%H:%M:%SZ; printf '%s\n' "$@"; } >> "$REPORT" 2>/dev/null || true
    printf '%s\n' "$@" >&2 2>/dev/null || true
}
say() { echo "$@" 2>/dev/null || true; }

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

VERSION="$1"
MANIFEST="${RELEASE_DIR}/${VERSION}.json"
[[ -f "$MANIFEST" ]] || { echo "ERROR: no manifest for ${VERSION} at ${MANIFEST}" >&2; echo "Run '$0' with no arguments to list what is available." >&2; exit 1; }

BACKEND_IMAGE="$(field backend)"
FRONTEND_IMAGE="$(field frontend)"
SCHEMA_VERSION="$(field schema_version)"
TAKEN_AT="$(field taken_at)"
TAKEN_AT="${TAKEN_AT:-unknown}"
DUMP_FILE="${RELEASE_DIR}/$(field dump)"

# Advisory, unlike the digests below — it is read by a human off the banner and
# nothing branches on it. Named explicitly so a manifest written by the window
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
gzip -t "$DUMP_FILE" || { echo "ERROR: dump fails its integrity check — do NOT roll back to it." >&2; exit 1; }

CURRENT_SCHEMA="$(docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -tAc \
    "$SCHEMA_VERSION_SQL" 2>/dev/null | tr -d '[:space:]' || echo unknown)"

# --- Show the plan before doing any of it -------------------------------------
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

  A dump of the CURRENT state is taken first, so this is reversible.
────────────────────────────────────────────────────────────────────────

PLAN

read -r -p "Type the version (${VERSION}) to proceed, anything else to abort: " CONFIRM
[[ "$CONFIRM" = "$VERSION" ]] || { echo "Aborted. Nothing changed."; exit 0; }

# A MARKER or a pin means an earlier rollback got as far as the restore: the database may already be the old one,
# and `docker compose start` would restart the BAD release's containers against it. Never advise it then.
MARKER="${RELEASE_DIR}/.rollback-in-progress"
REPORT="${RELEASE_DIR}/rollback-report-${VERSION}.txt"
UNDO="${RELEASE_DIR}/undo-rollback-${VERSION}.sh"
PRIOR=false
if [[ -e "$MARKER" ]] || [[ -e "$OVERRIDE_FILE" ]]; then PRIOR=true; fi
# The dump of the state before the FIRST run of this rollback: the one an undo must restore.
ORIGINAL=""
if [[ -f "$MARKER" ]] && [[ "$(sed -n 1p "$MARKER")" = "$VERSION" ]]; then
    ORIGINAL="$(sed -n 2p "$MARKER")"
elif [[ -f "$OVERRIDE_FILE" ]]; then
    ORIGINAL="$(sed -n "s|^# State before the rollback of ${VERSION}: ||p" "$OVERRIDE_FILE")"
fi
[[ -f "$ORIGINAL" ]] || ORIGINAL=""

# --- 1. Safety dump of where we are now ---------------------------------------
SAFETY="${RELEASE_DIR}/goldenhour_pre-rollback-${VERSION}-$(date -u +%Y%m%dT%H%M%SZ)-$$.sql.gz"
echo "==> Dumping current state first: ${SAFETY}"
if ! docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" \
        --clean --if-exists --no-owner --no-privileges | gzip > "${SAFETY}.partial" \
    || ! gzip -t "${SAFETY}.partial"; then
    rm -f "${SAFETY}.partial"
    report "ERROR: the safety dump of the current state failed — refusing to continue." \
        "  Nothing was stopped or changed."
    exit 1
fi
mv "${SAFETY}.partial" "$SAFETY"
echo "    ok ($(du -h "$SAFETY" | cut -f1))"
ORIGINAL="${ORIGINAL:-$SAFETY}"

# The undo, as a file: restores the state from before this rollback, with the same all-or-nothing restore.
{
    echo '#!/bin/bash'
    echo "# Undo of the rollback of ${VERSION}: back to the state saved in the dump below."
    echo 'set -euo pipefail'
    printf 'cd %q\n' "$COMPOSE_DIR"
    echo 'docker compose stop goldenhour-backend goldenhour-frontend'
    printf '{ printf "%%s\\n" %q; gunzip -c %q && printf "%%s\\n" %q; } \\\n' "$SQL_BEFORE" "$ORIGINAL" "$SQL_AFTER"
    printf '    | docker exec -i %q psql -U %q -d %q -v ON_ERROR_STOP=1 \\\n' "$PG_CONTAINER" "$PG_USER" "$PG_DB"
    printf '    | grep -F %q >/dev/null \\\n' "$COMMIT_MARK"
    echo '    || { echo "UNDO FAILED: the application is stopped and the database is as it was, or unknown." >&2'
    echo '         echo "Check it, then run this file again." >&2; exit 1; }'
    printf 'rm -f %q %q\n' "$OVERRIDE_FILE" "$MARKER"
    echo 'docker compose up -d --no-deps goldenhour-backend goldenhour-frontend'
    echo 'echo "Undone. Check: docker compose ps"'
} > "$UNDO"

# From here the application is stopped, so no way out of this script may be silent. Whatever ends it early (a
# failed command under `set -e`, a signal), the EXIT trap says what state the database and the site are in and
# what to run next. STAGE is empty while there is nothing to report.
STAGE=""
RERUN="$0 ${VERSION}"
UP_OLD="cd ${COMPOSE_DIR} && docker compose up -d --no-deps goldenhour-backend goldenhour-frontend"
START_BAD="cd ${COMPOSE_DIR} && docker compose start goldenhour-backend goldenhour-frontend"
NOT_START="  Do not start the application containers by hand: an earlier run may have restored the database."
# shellcheck disable=SC2329  # called from the EXIT trap
report_unfinished() {
    [[ -n "$STAGE" ]] || return 0
    set +e
    local lines=("" "ROLLBACK OF ${VERSION} DID NOT FINISH.")
    case "$STAGE" in
        stopping)
            lines+=("  Database: unchanged by this run."
                "  Site:     may be DOWN (stopping the application containers failed part way).")
            if [[ "$PRIOR" = true ]]; then
                lines+=("$NOT_START" "  Next:     ${RERUN}")
            else
                lines+=("  Next:     ${START_BAD}" "            brings the current release back; then run ${RERUN} again.")
            fi ;;
        restoring)
            lines+=("  Database: UNKNOWN. The restore was interrupted; it is one transaction, so it is either"
                "            unchanged or fully restored."
                "  Site:     DOWN (application containers stopped). Do not start them by hand."
                "  Next:     ${RERUN}") ;;
        restored)
            lines+=("  Database: RESTORED to the state before ${VERSION}."
                "  Site:     DOWN (application containers stopped)."
                "  Images:   NOT pinned. Do not run 'docker compose up' now: it would start the bad release."
                "  Next:     fix the error above (is ${COMPOSE_DIR} writable, is the disk full?), then ${RERUN}") ;;
        checking)
            lines+=("  Database: RESTORED; its schema version has NOT been checked."
                "  Site:     DOWN (application containers stopped). Production is pinned to the previous images."
                "  Next:     ${RERUN}") ;;
        pinned)
            lines+=("  Database: RESTORED; schema ${RESTORED_SCHEMA}."
                "  Site:     DOWN or partly started. Production is pinned to the previous images."
                "  Next:     ${UP_OLD}") ;;
    esac
    lines+=("  The state before this rollback is saved in ${ORIGINAL}" "  To undo: bash ${UNDO}")
    report "${lines[@]}"
}
trap report_unfinished EXIT
# A closed terminal must end in the report above, not kill the script silently on its next write.
trap '' PIPE

# --- 2. Stop the app, leaving the database up ---------------------------------
# The restore drops the schema, which would wait for ever on the backend's connections.
say "==> Stopping application containers (database stays up)"
cd "$COMPOSE_DIR"
STAGE="stopping"
docker compose stop goldenhour-backend goldenhour-frontend

# --- 3. Restore -----------------------------------------------------------------
say "==> Restoring ${DUMP_FILE}"
printf '%s\n%s\n' "$VERSION" "$ORIGINAL" > "$MARKER"
STAGE="restoring"
# ON_ERROR_STOP, and COMMIT sent only after the whole dump:
#   Without ON_ERROR_STOP, psql reports success having skipped every statement it
#   could not apply, and would go on to commit half a database.
#   NOT --single-transaction: psql then commits whatever it has when its input
#   simply ends, so a cut stream (gunzip killed, Ctrl-C, a dropped session) left
#   a part-restored database. Here a cut stream never reaches COMMIT.
set +e
{ printf '%s\n' "$SQL_BEFORE"; gunzip -c "$DUMP_FILE" && printf '%s\n' "$SQL_AFTER"; } \
    | docker exec -i "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -v ON_ERROR_STOP=1 \
    | grep -F "$COMMIT_MARK" >/dev/null
RC=("${PIPESTATUS[@]}")
set -e
if [[ "${RC[2]}" -ne 0 ]]; then
    # COMMIT was not confirmed. "Unchanged" is proven only if COMMIT was never sent (the stream feeding psql
    # failed) or the server refused a statement (psql exit 3). Anything else may have dropped around COMMIT.
    if [[ "${RC[0]}" -ne 0 ]] || [[ "${RC[1]}" -eq 3 ]]; then
        lines=("" "ERROR: the restore failed and was not committed — the database is unchanged by this run."
            "  Site:     DOWN (application containers stopped).")
        if [[ "$PRIOR" = true ]]; then
            lines+=("  Database: unchanged by this run; an earlier run may already have restored it."
                "$NOT_START" "  Next:     ${RERUN}")
        else
            rm -f "$MARKER"
            lines+=("  Database: unchanged. Production is still on the bad release." "  Next:     ${START_BAD}")
        fi
    else
        lines=("" "ERROR: the restore ended without confirming its COMMIT."
            "  Database: UNKNOWN. It is one transaction, so it is either unchanged or fully restored."
            "  Site:     DOWN (application containers stopped). Do not start them by hand."
            "  Next:     ${RERUN}")
    fi
    report "${lines[@]}"
    STAGE=""
    exit 1
fi
STAGE="restored"

# --- 4. Pin the old digests ----------------------------------------------------
# Pinned as soon as the database is restored, before anything else can fail: from here a bare
# `docker compose up` starts the previous build, not the bad release.
# Written as a compose override so the real docker-compose.yml is untouched.
# It stays on disk deliberately: while it exists, production is pinned to the
# rolled-back build and a stray `docker compose up` cannot silently restore the
# broken release. Delete it when you fix forward.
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
STAGE="checking"

# --- 5. Start, only against a schema that is known to match ---------------------
RESTORED_SCHEMA=""
for attempt in 1 2 3 4 5; do
    RESTORED_SCHEMA="$(docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -tAc \
        "$SCHEMA_VERSION_SQL" | tr -d '[:space:]')" || RESTORED_SCHEMA=""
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
    lines+=("  The state before this rollback is saved in ${ORIGINAL}" "  To undo: bash ${UNDO}")
    report "${lines[@]}"
    STAGE=""
    exit 1
fi
STAGE="pinned"

say "==> Starting the previous images"
docker compose -f docker-compose.yml -f "$OVERRIDE_FILE" up -d --no-deps goldenhour-backend goldenhour-frontend

# --- 6. Confirm it came back ----------------------------------------------------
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
if [[ "$healthy" = true ]]; then
    rm -f "$MARKER"
    TITLE="ROLLBACK COMPLETE — backend healthy"
else
    TITLE="ROLLBACK APPLIED — BACKEND NOT HEALTHY, check: docker compose logs goldenhour-backend"
fi
DONE_TEXT="
────────────────────────────────────────────────────────────────────────
${TITLE}
────────────────────────────────────────────────────────────────────────
  Running:     ${BACKEND_IMAGE}
  Schema:      ${RESTORED_SCHEMA}
  Undo this:   bash ${UNDO}
               (back to the database saved in ${ORIGINAL}, pin removed, :latest started)

  Production is PINNED by ${OVERRIDE_FILE}.
  When you fix forward, delete it or the pin will outlive the problem:
      rm ${OVERRIDE_FILE}
────────────────────────────────────────────────────────────────────────
"
{ date -u +%Y-%m-%dT%H:%M:%SZ; printf '%s\n' "$DONE_TEXT"; } >> "$REPORT" 2>/dev/null || true
say "$DONE_TEXT"
[[ "$healthy" = true ]]
