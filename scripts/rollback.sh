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
# and what to run next.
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

# --- 1. Safety dump of where we are now ---------------------------------------
SAFETY="${RELEASE_DIR}/goldenhour_pre-rollback-${VERSION}-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
echo "==> Dumping current state first: ${SAFETY}"
docker exec "$PG_CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" \
    --clean --if-exists --no-owner --no-privileges | gzip > "$SAFETY"
gzip -t "$SAFETY" || { echo "ERROR: safety dump failed its check — refusing to continue." >&2; exit 1; }
echo "    ok ($(du -h "$SAFETY" | cut -f1))"

# From here the application is stopped, so no way out of this script may be silent. Whatever ends it early (a
# failed command under `set -e`, a signal), the EXIT trap says what state the database and the site are in and
# what to run next. STAGE is empty while there is nothing to report.
# It never advises `docker compose start` after a restore: that restarts the stopped containers of the BAD
# release, which would apply its migrations to the restored database.
STAGE=""
RERUN="$0 ${VERSION}"
UP_OLD="cd ${COMPOSE_DIR} && docker compose up -d --no-deps goldenhour-backend goldenhour-frontend"
# shellcheck disable=SC2329  # called from the EXIT trap
report_unfinished() {
    [[ -n "$STAGE" ]] || return 0
    echo ""
    echo "ROLLBACK OF ${VERSION} DID NOT FINISH."
    case "$STAGE" in
        stopping)
            echo "  Database: unchanged."
            echo "  Site:     may be DOWN (stopping the application containers failed part way)."
            echo "  Next:     cd ${COMPOSE_DIR} && docker compose start goldenhour-backend goldenhour-frontend"
            echo "            brings the current release back; then run ${RERUN} again." ;;
        restoring)
            echo "  Database: UNKNOWN. The restore was interrupted; it is one transaction, so it is either"
            echo "            unchanged or fully restored."
            echo "  Site:     DOWN (application containers stopped). Do not start them by hand."
            echo "  Next:     ${RERUN}" ;;
        restored)
            echo "  Database: RESTORED to the state before ${VERSION}."
            echo "  Site:     DOWN (application containers stopped)."
            echo "  Images:   NOT pinned. Do not run 'docker compose up' now: it would start the bad release."
            echo "  Next:     fix the error above (is ${COMPOSE_DIR} writable, is the disk full?), then ${RERUN}" ;;
        pinned)
            echo "  Database: RESTORED; schema ${RESTORED_SCHEMA}."
            echo "  Site:     DOWN or partly started. Production is pinned to the previous images."
            echo "  Next:     ${UP_OLD}" ;;
    esac
    echo "  The state before this run is saved in ${SAFETY}"
}
trap 'report_unfinished >&2' EXIT

# --- 2. Stop the app, leaving the database up ---------------------------------
# The restore uses --clean, whose DROPs fail while the backend holds connections.
echo "==> Stopping application containers (database stays up)"
cd "$COMPOSE_DIR"
STAGE="stopping"
docker compose stop goldenhour-backend goldenhour-frontend

# --- 3. Restore -----------------------------------------------------------------
echo "==> Restoring ${DUMP_FILE}"
STAGE="restoring"
# ON_ERROR_STOP + --single-transaction, both required:
#   Without ON_ERROR_STOP, psql reports success having skipped every statement it
#   could not apply, so a dump that restores half its tables still printed
#   "ROLLBACK COMPLETE" and left a database that is neither the old schema nor
#   the new one.
#   --single-transaction then makes it all-or-nothing: on any error the database
#   is left exactly as it was, which is recoverable, rather than half-restored,
#   which is not.
if ! gunzip -c "$DUMP_FILE" | docker exec -i "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" \
        -v ON_ERROR_STOP=1 --single-transaction >/dev/null; then
    echo "ERROR: restore failed and was rolled back — the database is unchanged." >&2
    echo "  Database: unchanged." >&2
    echo "  Site:     DOWN (application containers stopped). Production is still on the bad release." >&2
    echo "  Next:     cd ${COMPOSE_DIR} && docker compose start goldenhour-backend goldenhour-frontend" >&2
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
services:
  goldenhour-backend:
    image: ${BACKEND_IMAGE}
  goldenhour-frontend:
    image: ${FRONTEND_IMAGE}
OVERRIDE
mv "${OVERRIDE_FILE}.partial" "$OVERRIDE_FILE"

# --- 5. Start, only against a schema that is known to match ---------------------
RESTORED_SCHEMA="$(docker exec "$PG_CONTAINER" psql -U "$PG_USER" -d "$PG_DB" -tAc \
    "$SCHEMA_VERSION_SQL" | tr -d '[:space:]')" || RESTORED_SCHEMA=""
echo "    schema now at ${RESTORED_SCHEMA:-(could not be read)} (expected ${SCHEMA_VERSION})"
REFUSAL=""
if [[ -z "$RESTORED_SCHEMA" ]]; then
    REFUSAL="the restored schema version could not be read"
else
    case "$SCHEMA_VERSION" in
        "not recorded"|unknown|none) ;; # nothing to compare with: the restore and the digests are one pair
        "$RESTORED_SCHEMA") ;;
        *) REFUSAL="the restored schema is ${RESTORED_SCHEMA}, but the manifest recorded ${SCHEMA_VERSION}" ;;
    esac
fi
if [[ -n "$REFUSAL" ]]; then
    {
        echo ""
        echo "ROLLBACK OF ${VERSION} STOPPED BEFORE STARTING THE APPLICATION: ${REFUSAL}."
        echo "  Database: RESTORED from ${DUMP_FILE}"
        echo "  Site:     DOWN (application containers stopped). Production is pinned to the previous images."
        echo "  Check:    docker exec ${PG_CONTAINER} psql -U ${PG_USER} -d ${PG_DB} -c \"SELECT version, success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 5\""
        echo "  Next:     ${RERUN}   (restores again and re-checks)"
        echo "            Only if the check shows schema ${SCHEMA_VERSION}: ${UP_OLD}"
        echo "  The state before this run is saved in ${SAFETY}"
    } >&2
    STAGE=""
    exit 1
fi
STAGE="pinned"

echo "==> Starting the previous images"
docker compose -f docker-compose.yml -f "$OVERRIDE_FILE" up -d --no-deps goldenhour-backend goldenhour-frontend

# --- 6. Confirm it came back ----------------------------------------------------
echo "==> Waiting for backend health"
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
cat <<DONE

────────────────────────────────────────────────────────────────────────
$([[ "$healthy" = true ]] && echo "ROLLBACK COMPLETE — backend healthy" || echo "ROLLBACK APPLIED — BACKEND NOT HEALTHY, check: docker compose logs goldenhour-backend")
────────────────────────────────────────────────────────────────────────
  Running:     ${BACKEND_IMAGE}
  Schema:      ${RESTORED_SCHEMA}
  Undo this:   gunzip -c ${SAFETY} | docker exec -i ${PG_CONTAINER} psql -U ${PG_USER} -d ${PG_DB}

  Production is PINNED by ${OVERRIDE_FILE}.
  When you fix forward, delete it or the pin will outlive the problem:
      rm ${OVERRIDE_FILE}
────────────────────────────────────────────────────────────────────────

DONE
[[ "$healthy" = true ]]
