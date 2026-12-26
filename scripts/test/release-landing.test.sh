#!/bin/bash
# release-landing.sh's port preflight, run for real: a throwaway repository stands in for origin and for the
# host's checkout, `ssh` runs the remote script here under a fake HOME, and `docker` is a stub. What it proves:
# a host that will not let an unprivileged container listen on 80 is refused before its landing/ files or its
# container change, and a host that will is deployed to.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

CASE="$(mktemp -d)" || exit 1
trap 'rm -rf "$CASE"' EXIT
export EVENTS="$CASE/events.log" FAKE_HOME="$CASE/host" GIT_CONFIG_GLOBAL="$CASE/gitconfig" GIT_CONFIG_NOSYSTEM=1
git config --global user.name test
git config --global user.email test@example.invalid
git config --global init.defaultBranch main

# The "origin": the real release-landing.sh, and the smallest landing/ its own asset preflight accepts.
ORIGIN="$CASE/origin"
git init -q "$ORIGIN"
mkdir -p "$ORIGIN/landing/guide"
cp "$REPO/release-landing.sh" "$ORIGIN/"
printf '<link href="photocast.css">\n' > "$ORIGIN/landing/index.html"
echo 'body {}' > "$ORIGIN/landing/photocast.css"
echo '<p>guide</p>' > "$ORIGIN/landing/guide/index.html"
printf 'COPY index.html /x/\nCOPY photocast.css /x/\nCOPY guide/ /x/guide/\n' > "$ORIGIN/landing/Dockerfile"
printf 'services:\n  landing:\n    sysctls:\n      # - net.ipv4.ip_unprivileged_port_start=1024\n      - net.ipv4.ip_unprivileged_port_start=0\n' \
    > "$ORIGIN/landing/docker-compose.yml"
git -C "$ORIGIN" add -A && git -C "$ORIGIN" commit -qm one
mkdir -p "$FAKE_HOME" "$CASE/bin"
git clone -q "$ORIGIN" "$FAKE_HOME/goldenhour"
LAPTOP="$CASE/laptop"
git clone -q "$ORIGIN" "$LAPTOP"
echo 'body { color: red }' > "$ORIGIN/landing/photocast.css"
git -C "$ORIGIN" commit -qam two

# Stubs, written one printf line at a time.
# ssh -o BatchMode=yes -o ConnectTimeout=10 HOST CMD...
# shellcheck disable=SC2016 # the stubs expand their own variables
{
    printf '%s\n' '#!/bin/bash' 'shift 5' 'HOME="$FAKE_HOME" exec bash -c "$*"' > "$CASE/bin/ssh"
    # `compose` fails, so a deploy stops there: what matters is that it got that far.
    printf '%s\n' '#!/bin/bash' 'echo "docker $*" >> "$EVENTS"' 'case "$1" in' \
        '    run) echo "${STUB_PORT_FLOOR-0}"; exit "${STUB_PREFLIGHT_RC:-0}" ;;' \
        '    inspect|compose) exit 1 ;;' 'esac' 'exit 0' > "$CASE/bin/docker"
    # Not on every developer's machine; the host has it.
    printf '%s\n' '#!/bin/bash' 'shift' 'exec "$@"' > "$CASE/bin/timeout"
}
chmod +x "$CASE/bin/ssh" "$CASE/bin/docker" "$CASE/bin/timeout"
export PATH="$CASE/bin:$PATH"

run_release() {
    : > "$EVENTS"
    OUT="$(cd "$LAPTOP" && bash release-landing.sh --host fake@host --yes 2>&1)"
    RC=$?
    EV="$(cat "$EVENTS")"
}

# refused NAME
refused() {
    run_release
    assert_eq "$1: fails" 1 "$RC"
    assert_contains "$1: says why" "$OUT" "$2"
    assert_contains "$1: says the site is untouched" "$OUT" "running site and its configuration are untouched"
    assert_not_contains "$1: offers no rollback" "$OUT" "Roll back with"
    assert_eq "$1: the host's files are as they were" "body {}" "$(cat "$FAKE_HOME/goldenhour/landing/photocast.css")"
    assert_not_contains "$1: nothing built or started" "$EV" "docker compose"
}

echo "-- the engine refuses the sysctl"
export STUB_PREFLIGHT_RC=125 STUB_PORT_FLOOR=""
refused "refused" "Could not check whether fake@host"
assert_not_contains "a failed run does not blame the engine" "$OUT" "fake@host cannot"
assert_contains "tried the compose file's own sysctl" "$EV" \
    "docker run --rm --sysctl=net.ipv4.ip_unprivileged_port_start=0 --entrypoint cat alpine"
echo "-- the floor is not 0"
export STUB_PREFLIGHT_RC=0 STUB_PORT_FLOOR=1024
refused "floor 1024" "fake@host cannot let an unprivileged process in a container listen on port 80"
echo "-- the floor is 0: the deploy goes ahead"
export STUB_PORT_FLOOR=0
run_release
assert_contains "the files were updated" "$(cat "$FAKE_HOME/goldenhour/landing/photocast.css")" "red"
assert_contains "and the build started" "$EV" "docker compose build"

finish_tests
