#!/bin/bash
# scripts/web-image-check.sh reads the port sysctl from the compose files before it touches Docker: a setting
# that is only there as a comment must not count. Run on a copy of the script beside made-up compose files.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

CASE="$(mktemp -d)" || exit 1
trap 'rm -rf "$CASE"' EXIT
mkdir -p "$CASE/scripts" "$CASE/landing" "$CASE/bin"
cp "$HERE/../web-image-check.sh" "$CASE/scripts/"
: > "$CASE/old.conf"
# Stops the script at its first Docker call.
printf '%s\n' '#!/bin/bash' 'echo "docker was reached" >&2' 'exit 1' > "$CASE/bin/docker"
chmod +x "$CASE/bin/docker"

run_check() {
    OUT="$(PATH="$CASE/bin:$PATH" bash "$CASE/scripts/web-image-check.sh" "$CASE/old.conf" 2>&1)"
    RC=$?
}
setting='      - net.ipv4.ip_unprivileged_port_start=0'
comment='      # - net.ipv4.ip_unprivileged_port_start=0'

echo "-- only a commented-out setting"
printf '%s\n' "$comment" > "$CASE/docker-compose.yml"
printf '%s\n' "$setting" > "$CASE/landing/docker-compose.yml"
run_check
assert_eq "fails" 1 "$RC"
assert_contains "says the setting is missing" "$OUT" "must state ip_unprivileged_port_start"
assert_not_contains "before Docker" "$OUT" "docker was reached"

echo "-- the setting is stated"
printf '%s\n' "$comment" "$setting" > "$CASE/docker-compose.yml"
run_check
assert_contains "goes on to Docker" "$OUT" "docker was reached"

finish_tests
