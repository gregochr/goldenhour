#!/bin/bash
# ============================================================================
# Put back the nginx.conf and docker-compose.yml that were in place before a release, when the deploy job has written
# the new ones but the containers that were already running are still running (a failed `docker compose pull`, or a
# failed `up` that recreated nothing). Without it a later restart would meet files those containers were not started
# with. Run by .github/workflows/deploy.yml from the tag being released.
#
# The copies are the ones pre-release-backup.sh saved beside the release's rollback point. A re-run of a tag keeps the
# FIRST run's point, whose copies are older than containers that first run started, so they are used only if both
# containers already existed when the point was taken. Copied INTO the existing files: nginx.conf is a single-file bind
# mount and must keep its inode.
#
# Usage: ./put-back-config.sh <version>
#   COMPOSE_DIR  default $HOME/goldenhour
#   BACKUP_DIR   default $HOME/goldenhour-backups
# Exit: 0 both put back, or deliberately left alone (and said so); 1 a file could not be put back.
# ============================================================================

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source-path=SCRIPTDIR source=lib/release-manifest.sh
source "${SCRIPT_DIR}/lib/release-manifest.sh"

VERSION="${1:?usage: put-back-config.sh <version>}"
COMPOSE_DIR="${COMPOSE_DIR:-${HOME}/goldenhour}"
MANIFEST="${BACKUP_DIR:-${HOME}/goldenhour-backups}/pre-release/${VERSION}.json"

taken=""
[[ ! -f "$MANIFEST" ]] || taken="$(field taken_at)"
taken="${taken%Z}"
for container in goldenhour-backend goldenhour-frontend; do
    created="$(docker inspect -f '{{.Created}}' "$container" 2>/dev/null)" || created=""
    created="${created%%.*}"
    created="${created%Z}"
    if [[ -z "$taken" || -z "$created" || "$created" > "$taken" ]]; then
        echo "Configuration NOT put back: cannot tell that the copies saved for ${VERSION} are what ${container} was started with."
        echo "nginx.conf and docker-compose.yml in ${COMPOSE_DIR} are ${VERSION}'s. Compare them before restarting anything."
        exit 0
    fi
done

rc=0
for pair in nginx_conf:nginx.conf compose_file:docker-compose.yml; do
    name="$(field "${pair%%:*}")"
    file="${COMPOSE_DIR}/${pair#*:}"
    saved="$(dirname "$MANIFEST")/${name}"
    if [[ -z "$name" || ! -f "$saved" ]]; then
        echo "WARNING: no saved copy of ${pair#*:}: ${file} is still ${VERSION}'s."
        rc=1
    elif cp "$saved" "$file" && cmp -s "$saved" "$file"; then
        echo "Put back ${file} (from ${name})."
    else
        # A full disk can leave the file cut short, so say nothing about which release it is.
        echo "::error::${file} may be incomplete: putting it back failed. Do not restart anything until you have run:"
        echo "    cp ${saved} ${file}"
        rc=1
    fi
done
exit "$rc"
