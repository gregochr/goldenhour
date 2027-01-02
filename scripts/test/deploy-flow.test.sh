#!/bin/bash
# Simulates the control flow of the deploy job's SSH script (docs/engineering/engineering-gaps-plan.md, Phase 4,
# R1, R3, R4, R6) with stubs: the script is extracted from .github/workflows/deploy.yml and run for real under a
# fake HOME, with stub `git`, `docker` and `mkdir` first on PATH and stub release scripts inside a fake tag.
#
# What it proves:
#   - a failure BEFORE `up` never reaches a rollback (and never reaches the pull);
#   - a failed `up` still reaches the checks, is never a pass, and leaves an untouched old release alone;
#   - a release failure AFTER `up` with SMOKE_ENFORCE unset fails the job but does not roll back;
#   - with SMOKE_ENFORCE=true it rolls back, and the rollback's 1 or 2 is the job's exit code;
#   - inconclusive (3) and misconfigured (4) never roll back, enforced or not;
#   - record-deployed-images.sh runs only on success;
#   - the outgoing configuration is backed up BEFORE the new one is written;
#   - the smoke password reaches the release scripts' environment and is never printed.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

SECRET="s3cr3t-smoke-pw-DO-NOT-PRINT"
CASES=()
cleanup_cases() {
    local d
    for d in "${CASES[@]}"; do rm -rf "$d"; done
}
trap cleanup_cases EXIT
ORIGINAL_PATH="$PATH"

new_case() {
    CASE="$(mktemp -d)"
    CASES+=("$CASE")
    mkdir -p "$CASE/home/goldenhour" "$CASE/bin" "$CASE/fixture/scripts/lib" "$CASE/tagfiles"
    bash "$HERE/extract-deploy-script.sh" "$REPO/.github/workflows/deploy.yml" > "$CASE/deploy-script.sh"

    echo "OLD nginx" > "$CASE/home/goldenhour/nginx.conf"
    echo "OLD compose" > "$CASE/home/goldenhour/docker-compose.yml"
    echo "NEW nginx" > "$CASE/tagfiles/nginx.conf"
    printf 'services:\n  goldenhour-db:\n    volumes:\n      - pgdata:/var/lib/postgresql/data\n  goldenhour-frontend:\n    sysctls:\n      # - net.ipv4.ip_unprivileged_port_start=1024\n      - net.ipv4.ip_unprivileged_port_start=0\n' > "$CASE/tagfiles/docker-compose.yml"
    cp "$REPO/scripts/lib/release-manifest.sh" "$CASE/fixture/scripts/lib/"
    cp "$REPO/scripts/put-back-config.sh" "$CASE/fixture/scripts/"
    printf '#!/bin/bash\necho "the tag copy"\n' > "$CASE/fixture/scripts/rollback.sh"
    mkdir "$CASE/home/goldenhour/scripts"
    printf '#!/bin/bash\necho "months old"\n' > "$CASE/home/goldenhour/scripts/rollback.sh"

    # The stub release scripts record WHAT they saw into $EVENTS and exit as the case dictates.
    cat > "$CASE/fixture/scripts/pre-release-backup.sh" <<'EOF'
#!/bin/bash
echo "backup $1 nginx=$(cat "$HOME/goldenhour/nginx.conf") compose_dir=$COMPOSE_DIR" >> "$EVENTS"
exit "${STUB_BACKUP_RC:-0}"
EOF
    cat > "$CASE/fixture/scripts/prod-health.sh" <<'EOF'
#!/bin/bash
echo "health $*" >> "$EVENTS"
: > "$CASE_DIR/checked"
exit "${STUB_HEALTH_RC:-0}"
EOF
    cat > "$CASE/fixture/scripts/post-deploy-smoke.sh" <<'EOF'
#!/bin/bash
echo "smoke version=${RELEASE_VERSION:-unset} password=$([ -n "${SMOKE_DEPLOY_PASSWORD:-}" ] && echo set || echo unset) login_required=${SMOKE_LOGIN_REQUIRED:-unset}" >> "$EVENTS"
exit "${STUB_SMOKE_RC:-0}"
EOF
    cat > "$CASE/fixture/scripts/auto-rollback.sh" <<'EOF'
#!/bin/bash
echo "rollback $*" >> "$EVENTS"
[ "${STUB_ROLLBACK_PIN:-0}" != 1 ] || echo "services: {}" > "$HOME/goldenhour/docker-compose.override.yml"
exit "${STUB_ROLLBACK_RC:-1}"
EOF
    cat > "$CASE/fixture/scripts/record-deployed-images.sh" <<'EOF'
#!/bin/bash
echo "record" >> "$EVENTS"
exit 0
EOF

    cat > "$CASE/bin/git" <<'EOF'
#!/bin/bash
case "$1" in
    fetch) echo "git fetch" >> "$EVENTS" ;;
    archive)
        [ "${STUB_ARCHIVE_FAIL:-0}" = 1 ] && { echo "fatal: not a valid object name" >&2; exit 128; }
        tar -c -C "$CASE_DIR/fixture" scripts ;;
    show) cat "$CASE_DIR/tagfiles/${2#*:}" ;;
    *) echo "unexpected git $*" >&2; exit 99 ;;
esac
EOF
    cat > "$CASE/bin/docker" <<'EOF'
#!/bin/bash
if [ "$1" = inspect ]; then
    name="${@: -1}"
    case "$name" in *backend) id="${STUB_BACKEND:-new}" ;; *) id="${STUB_FRONTEND:-new}" ;; esac
    # What it was before `up`: "old". After `up`: whatever the case says each one became.
    [ -f "$CASE_DIR/upped" ] || id=old
    echo "inspect $3 $name" >> "$CASE_DIR/inspect.log"
    [ "${STUB_INSPECT_FAIL:-0}" = 1 ] && { echo "Error: No such object: $name" >&2; exit 1; }
    # A daemon that is restarting: no answer between `up` and the checks.
    if [ "${STUB_DOWN_UNTIL_CHECKS:-0}" = 1 ] && [ -f "$CASE_DIR/upped" ] && [ ! -f "$CASE_DIR/checked" ]; then
        printf '\n'; echo "Cannot connect to the Docker daemon" >&2; exit 1
    fi
    # A stop that Docker finishes only after the first look.
    [ "${STUB_STOPS_LATE:-0}" != 1 ] || [ ! -f "$CASE_DIR/checked" ] || id=stopped
    case "$name" in *backend) made="${STUB_CREATED_BACKEND:-}" ;; *) made="${STUB_CREATED_FRONTEND:-}" ;; esac
    status=running
    case "$id" in stopped) id=old; status=exited ;; new) status="${STUB_NEW_STATUS:-running}" ;; esac
    case "$3" in
        '{{.Id}}') echo "$id-$name" ;;
        '{{.Id}} {{.State.Status}}') echo "$id-$name $status" ;;
        '{{.State.Status}} {{.State.Error}}') echo "$status stub-error-of-$name" ;;
        '{{.Created}}') echo "${made:-${STUB_CREATED:-2026-01-01T09:00:00.123456789Z}}" ;;
        *) echo "unexpected inspect $3" >&2; exit 99 ;;
    esac
    exit 0
fi
echo "docker $1 $2" >> "$EVENTS"
# The port preflight: the engine answers with the floor the case gives it. Any other `run` fails.
case "$*" in
    "run "*ip_unprivileged_port_start)
        echo "preflight $*" >> "$EVENTS"
        [ "${STUB_PREFLIGHT_HANGS:-0}" != 1 ] || exec /bin/sleep 30
        echo "${STUB_PORT_FLOOR-0}"
        exit "${STUB_PREFLIGHT_RC:-0}" ;;
esac
if [ "$1" = run ]; then exit 1; fi
if [ "$1 $2" = "compose up" ]; then
    : > "$CASE_DIR/upped"
    [ "${STUB_UP_IGNORES_TERM:-0}" != 1 ] || { trap '' TERM; exec /bin/sleep 30; }
    [ "${STUB_UP_HANGS:-0}" != 1 ] || exec /bin/sleep 30
    exit "${STUB_UP_RC:-0}"
fi
if [ "$1 $2" = "ps -a" ]; then
    # STUB_NAMES were never started ('created'); STUB_EXITED_NAMES ran once. The filter is honoured, as Docker does.
    # STUB_PS_DOWN: the daemon does not answer between `up` and the checks.
    if [ "${STUB_PS_DOWN:-0}" = 1 ] && [ -f "$CASE_DIR/upped" ] && [ ! -f "$CASE_DIR/checked" ]; then exit 1; fi
    printf '%s\n' ${STUB_NAMES:-}
    case "$*" in *status=created*) ;; *) printf '%s\n' ${STUB_EXITED_NAMES:-} ;; esac
fi
if [ "$1 $2" = "compose pull" ]; then [ "${STUB_PULL_HANGS:-0}" != 1 ] || exec /bin/sleep 30; fi
if [ "$1 $2" = "compose pull" ]; then exit "${STUB_PULL_RC:-0}"; fi
if [ "$1 $2" = "compose ps" ]; then
    [ "${STUB_PS_FAIL:-0}" = 1 ] && { echo "ps is broken" >&2; exit 1; }
    echo "STUB PS $3"
fi
exit 0
EOF
    cat > "$CASE/bin/sleep" <<'EOF'
#!/bin/bash
echo "sleep $1" >> "$EVENTS"
EOF
    # The script makes /home/gregochr/... which a CI runner cannot; everything else goes to the real mkdir.
    cat > "$CASE/bin/mkdir" <<'EOF'
#!/bin/bash
for a in "$@"; do case "$a" in /home/gregochr/*) exit 0 ;; esac; done
exec /bin/mkdir "$@"
EOF
    # Records what the script creates, so the cleanup check below looks at this run's own directory only.
    cat > "$CASE/bin/mktemp" <<EOF
#!/bin/bash
made="\$("$(PATH="$ORIGINAL_PATH" command -v mktemp)" "\$@")" || exit
echo "\$made" >> "$CASE/mktemp.log"
echo "\$made"
EOF
    chmod +x "$CASE"/bin/* "$CASE"/fixture/scripts/*.sh

    : > "$CASE/events.log"
    export CASE_DIR="$CASE" EVENTS="$CASE/events.log" HOME="$CASE/home" RELEASE_VERSION=v9
    export PATH="$CASE/bin:$ORIGINAL_PATH"
    export SMOKE_DEPLOY_PASSWORD="$SECRET"
    unset STUB_EXITED_NAMES STUB_PS_DOWN STUB_UP_IGNORES_TERM STUB_PULL_HANGS STUB_NAMES STUB_PULL_RC STUB_UP_HANGS STUB_DOWN_UNTIL_CHECKS STUB_STOPS_LATE STUB_CREATED_BACKEND STUB_CREATED_FRONTEND STUB_UP_RC STUB_BACKEND STUB_FRONTEND STUB_NEW_STATUS STUB_INSPECT_FAIL STUB_PS_FAIL STUB_CREATED STUB_ROLLBACK_PIN BACKUP_DIR
    unset STUB_PORT_FLOOR STUB_PREFLIGHT_RC STUB_PREFLIGHT_HANGS STUB_BACKUP_RC STUB_HEALTH_RC STUB_SMOKE_RC STUB_ROLLBACK_RC STUB_ARCHIVE_FAIL SMOKE_ENFORCE SMOKE_LOGIN_REQUIRED
}

run_deploy() {
    OUT="$(bash "$CASE/deploy-script.sh" 2>&1)"
    RC=$?
    EV="$(cat "$EVENTS")"
}

echo "-- everything passes"
new_case
# A host copy left owner-only: the frontend's unprivileged nginx must still be able to read the new one.
chmod 600 "$HOME/goldenhour/nginx.conf"
run_deploy
assert_eq "exit 0" 0 "$RC"
assert_contains "the backup saw the OUTGOING nginx.conf (it runs before the new one is written)" "$EV" "backup v9 nginx=OLD nginx"
assert_eq "the new nginx.conf was then written" "NEW nginx" "$(cat "$HOME/goldenhour/nginx.conf")"
assert_eq "and others can read it" "-rw-r--r--" "$(find "$HOME/goldenhour/nginx.conf" -printf '%M')"
assert_contains "the backup is told where the compose directory is" "$EV" "compose_dir=$HOME/goldenhour"
assert_contains "pull then up" "$EV" "docker compose"
assert_eq "exactly these actions, in this order" "git fetch
backup v9 nginx=OLD nginx compose_dir=$HOME/goldenhour
docker run --rm
preflight run --rm --sysctl=net.ipv4.ip_unprivileged_port_start=0 --entrypoint cat alpine /proc/sys/net/ipv4/ip_unprivileged_port_start
docker compose pull
docker ps -a
docker compose up
health --deploy --classify
smoke version=v9 password=set login_required=unset
record" "$EV"
assert_not_contains "no talk of a failed up" "$OUT" "up failed"
assert_contains "health runs with --deploy --classify" "$EV" "health --deploy --classify"
assert_contains "the smoke sees the version and the password" "$EV" "smoke version=v9 password=set"
assert_contains "images are recorded on success" "$EV" "record"
assert_not_contains "no rollback" "$EV" "rollback"
assert_not_contains "the password is never printed" "$OUT" "$SECRET"
SCRIPTS_DIR="$(grep '^/tmp/goldenhour-release-scripts\.' "$CASE/mktemp.log")"
assert_contains "the script made its scripts directory" "$SCRIPTS_DIR" "/tmp/goldenhour-release-scripts."
assert_eq "the scripts directory was cleaned up" gone "$([[ -e "$SCRIPTS_DIR" ]] && echo left || echo gone)"

echo "-- no smoke password configured: the smoke is still run, and sees none"
new_case
export SMOKE_DEPLOY_PASSWORD=""
run_deploy
assert_eq "exit 0" 0 "$RC"
assert_contains "smoke saw no password" "$EV" "password=unset"

echo "-- SMOKE_LOGIN_REQUIRED reaches the smoke"
new_case
export SMOKE_LOGIN_REQUIRED=true
run_deploy
assert_contains "login_required forwarded" "$EV" "login_required=true"

echo "-- a failure BEFORE up: the backup fails"
new_case
export STUB_BACKUP_RC=1 SMOKE_ENFORCE=true
run_deploy
assert_eq "the job fails" 1 "$RC"
assert_not_contains "no pull or up" "$EV" "docker compose"
assert_not_contains "no health check" "$EV" "health"
assert_not_contains "no rollback" "$EV" "rollback"
assert_not_contains "nothing recorded" "$EV" "record"
assert_eq "nginx.conf untouched" "OLD nginx" "$(cat "$HOME/goldenhour/nginx.conf")"

echo "-- a failure BEFORE up: the scripts cannot be extracted from the tag"
new_case
export STUB_ARCHIVE_FAIL=1 SMOKE_ENFORCE=true
run_deploy
assert_eq "the job fails" 1 "$RC"
assert_contains "says why" "$OUT" "could not extract scripts/"
assert_not_contains "no backup" "$EV" "backup"
assert_not_contains "no rollback" "$EV" "rollback"

echo "-- the preflight tries the compose file's own sysctl before anything is written or pulled"
new_case
run_deploy
assert_contains "with the sysctl the new compose file states" "$EV" \
    "preflight run --rm --sysctl=net.ipv4.ip_unprivileged_port_start=0 --entrypoint cat alpine"

# refused NAME: the engine said no; nothing may have changed and nothing may have been pulled or started.
refused() {
    export SMOKE_ENFORCE=true
    run_deploy
    assert_eq "$1: the job fails" 1 "$RC"
    assert_contains "$1: says why" "$OUT" "$2"
    assert_contains "$1: says the site is untouched" "$OUT" "running site and its configuration are untouched"
    assert_eq "$1: nginx.conf not written" "OLD nginx" "$(cat "$HOME/goldenhour/nginx.conf")"
    assert_eq "$1: compose file not written" "OLD compose" "$(cat "$HOME/goldenhour/docker-compose.yml")"
    assert_not_contains "$1: no pull or up" "$EV" "docker compose"
    assert_not_contains "$1: no rollback" "$EV" "rollback"
}
echo "-- a failure BEFORE up: the engine refuses the sysctl"
new_case
export STUB_PREFLIGHT_RC=125 STUB_PORT_FLOOR=""
refused "refused" "could not check whether this host"
assert_not_contains "a failed run does not blame the engine" "$OUT" "ERROR: this host cannot"
echo "-- a failure BEFORE up: the engine accepts the run but the floor is not 0"
new_case
export STUB_PORT_FLOOR=1024
refused "floor 1024" "this host cannot let an unprivileged process in a container listen on port 80"
assert_contains "names the value" "$OUT" "got '1024'"

echo "-- a failure BEFORE up: the port check hangs and is cut off by its limit"
new_case
sed -i 's/^PREFLIGHT_LIMIT_SECONDS=.*/PREFLIGHT_LIMIT_SECONDS=1/' "$CASE/deploy-script.sh"
export STUB_PREFLIGHT_HANGS=1
started=$SECONDS
refused "hanging check" "could not check whether this host"
assert_eq "cut off by the limit" 1 "$((SECONDS - started < 20 ? 1 : 0))"
assert_contains "the limit in the real script" "$(cat "$REPO/.github/workflows/deploy.yml")" "PREFLIGHT_LIMIT_SECONDS=30"
# shellcheck disable=SC2016 # matched literally
assert_contains "the check is killed if it ignores TERM" "$(cat "$REPO/.github/workflows/deploy.yml")" \
    'timeout --kill-after=10 "$PREFLIGHT_LIMIT_SECONDS"'

echo "-- a failure BEFORE up: a rollback pin is in place"
new_case
printf '# Written by scripts/auto-rollback.sh (the AUTOMATIC image-only rollback) for release v8\nservices: {}\n' > "$HOME/goldenhour/docker-compose.override.yml"
export SMOKE_ENFORCE=true
run_deploy
assert_eq "the job fails" 1 "$RC"
assert_contains "names the script that wrote the pin" "$OUT" "scripts/auto-rollback.sh"
assert_not_contains "no backup, no pull" "$EV" "backup"
assert_not_contains "no rollback" "$EV" "rollback"

echo "-- a failure BEFORE up: the PGDATA guard refuses a bind mount with no database (and reads the NEW compose file)"
new_case
printf 'services:\n  goldenhour-db:\n    volumes:\n      - /nonexistent/pgdata:/var/lib/postgresql/data\n' > "$CASE/tagfiles/docker-compose.yml"
export SMOKE_ENFORCE=true
run_deploy
assert_eq "the job fails" 1 "$RC"
assert_contains "the guard's message" "$OUT" "holds no Postgres data directory"
assert_contains "the backup still ran first" "$EV" "backup v9 nginx=OLD nginx"
assert_not_contains "no pull" "$EV" "docker compose"
assert_not_contains "no rollback" "$EV" "rollback"

echo "-- AFTER up, release broken (smoke exit 1), SMOKE_ENFORCE unset: fails, no rollback"
new_case
export STUB_SMOKE_RC=1
run_deploy
assert_eq "exit 1" 1 "$RC"
assert_not_contains "no rollback" "$EV" "rollback"
assert_not_contains "not recorded as running" "$EV" "record"
assert_contains "says it is report-only" "$OUT" "NOT being rolled back (report-only)"

echo "-- AFTER up, release broken, SMOKE_ENFORCE=false or empty: still no rollback"
new_case
export STUB_SMOKE_RC=1 SMOKE_ENFORCE=false
run_deploy
assert_eq "exit 1" 1 "$RC"
assert_not_contains "no rollback" "$EV" "rollback"
export SMOKE_ENFORCE=""
run_deploy
assert_not_contains "no rollback when empty" "$EV" "rollback"

echo "-- AFTER up, release broken (smoke exit 1), SMOKE_ENFORCE=true: rolls back"
new_case
export STUB_SMOKE_RC=1 SMOKE_ENFORCE=true STUB_ROLLBACK_RC=1
run_deploy
assert_eq "exit 1 (rolled back)" 1 "$RC"
assert_contains "auto-rollback ran for this version" "$EV" "rollback v9"
assert_not_contains "a rolled-back release is not recorded as running" "$EV" "record"
export STUB_ROLLBACK_RC=2
run_deploy
assert_eq "the rollback's exit 2 (manual action) is the job's exit" 2 "$RC"
export STUB_ROLLBACK_RC=0
run_deploy
assert_eq "a stray exit 0 from the rollback never makes the job green" 2 "$RC"

echo "-- AFTER up, containers unhealthy (health exit 1), enforced: rolls back and skips the smoke"
new_case
export STUB_HEALTH_RC=1 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 1" 1 "$RC"
assert_contains "auto-rollback ran" "$EV" "rollback v9"
assert_not_contains "smoke skipped" "$EV" "smoke"

echo "-- AFTER up, containers unhealthy, SMOKE_ENFORCE unset: no rollback"
new_case
export STUB_HEALTH_RC=1
run_deploy
assert_eq "exit 1" 1 "$RC"
assert_not_contains "no rollback" "$EV" "rollback"

echo "-- AFTER up, infrastructure (health exit 3), smoke clean: the smoke STILL runs, the job fails with 3, no rollback"
new_case
export STUB_HEALTH_RC=3 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 3" 3 "$RC"
assert_contains "the smoke ran despite the health result" "$EV" "smoke version=v9"
assert_not_contains "no rollback" "$EV" "rollback"
assert_not_contains "no record" "$EV" "record"

echo "-- health 3 (e.g. nginx answering 502 for /api) but the smoke finds the release broken (1): rolls back when enforced"
new_case
export STUB_HEALTH_RC=3 STUB_SMOKE_RC=1 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 1 (rolled back)" 1 "$RC"
assert_contains "the smoke ran" "$EV" "smoke version=v9"
assert_contains "auto-rollback ran" "$EV" "rollback v9"

echo "-- the same without SMOKE_ENFORCE: reports only"
new_case
export STUB_HEALTH_RC=3 STUB_SMOKE_RC=1
run_deploy
assert_eq "exit 1" 1 "$RC"
assert_not_contains "no rollback" "$EV" "rollback"

echo "-- health 3 and smoke 4: precedence 1 > 4 > 3 gives 4, never a rollback"
new_case
export STUB_HEALTH_RC=3 STUB_SMOKE_RC=4 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 4" 4 "$RC"
assert_not_contains "no rollback" "$EV" "rollback"

echo "-- health 2 (a usage error): treated as infrastructure; the smoke still runs; never a rollback"
new_case
export STUB_HEALTH_RC=2 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 3" 3 "$RC"
assert_contains "the smoke ran" "$EV" "smoke version=v9"
assert_not_contains "no rollback" "$EV" "rollback"

echo "-- AFTER up, smoke inconclusive (3), enforced: never rolls back"
new_case
export STUB_SMOKE_RC=3 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 3" 3 "$RC"
assert_not_contains "no rollback" "$EV" "rollback"
assert_not_contains "no record" "$EV" "record"

echo "-- AFTER up, smoke misconfigured (4), enforced: never rolls back"
new_case
export STUB_SMOKE_RC=4 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 4" 4 "$RC"
assert_not_contains "no rollback" "$EV" "rollback"
assert_not_contains "no record" "$EV" "record"

echo "-- AFTER up, smoke exits something unexpected (7), enforced: inconclusive, never a rollback"
new_case
export STUB_SMOKE_RC=7 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 3" 3 "$RC"
assert_not_contains "no rollback" "$EV" "rollback"

installed() { cat "$HOME/goldenhour/scripts/rollback.sh"; }
left_over() { find "$HOME/goldenhour/scripts" -name '.rollback.sh.*'; }
echo "-- the tag's rollback.sh is put on the host: a new file renamed into place, never written over"
new_case
exec 8< "$HOME/goldenhour/scripts/rollback.sh" # as a rollback that is running holds it
before="$(stat -c %i "$HOME/goldenhour/scripts/rollback.sh")"
run_deploy
assert_eq "exit 0" 0 "$RC"
assert_contains "the tag's copy" "$(installed)" "the tag copy"
assert_eq "a new inode" 1 "$([[ "$(stat -c %i "$HOME/goldenhour/scripts/rollback.sh")" != "$before" ]] && echo 1 || echo 0)"
assert_contains "the running one still reads its own" "$(cat <&8)" "months old"
exec 8<&-
assert_eq "executable" 755 "$(stat -c %a "$HOME/goldenhour/scripts/rollback.sh")"
assert_eq "nothing left over" "" "$(left_over)"

echo "-- it is there even when the release then fails, and before anything is started"
new_case
export STUB_SMOKE_RC=1
run_deploy
assert_contains "installed" "$(installed)" "the tag copy"

echo "-- a backup that fails installs nothing"
new_case
export STUB_BACKUP_RC=1
run_deploy
assert_contains "kept" "$(installed)" "months old"

echo "-- a host with no scripts directory gets one"
new_case
rm -r "$HOME/goldenhour/scripts"
run_deploy
assert_eq "exit 0" 0 "$RC"
assert_contains "installed" "$(installed)" "the tag copy"

for how in missing-from-tag empty-in-tag syntax-error no-directory target-is-directory cp-fails; do
    echo "-- the copy fails ($how): a warning, the old script stays, the deploy goes on"
    new_case
    case $how in
        missing-from-tag) rm "$CASE/fixture/scripts/rollback.sh" ;;
        empty-in-tag) : > "$CASE/fixture/scripts/rollback.sh" ;;
        syntax-error) echo 'if then' > "$CASE/fixture/scripts/rollback.sh" ;;
        no-directory) rm -r "$HOME/goldenhour/scripts"; : > "$HOME/goldenhour/scripts" ;;
        target-is-directory) rm "$HOME/goldenhour/scripts/rollback.sh"; mkdir "$HOME/goldenhour/scripts/rollback.sh" ;;
        cp-fails)
            # shellcheck disable=SC2016 # the stub expands its own variables
            printf '#!/bin/bash\n[[ "$*" != *.rollback.sh.* ]] || { echo part > "${@: -1}"; exit 1; }\nexec /bin/cp "$@"\n' > "$CASE/bin/cp"
            chmod +x "$CASE/bin/cp" ;;
    esac
    run_deploy
    assert_eq "$how: exit 0" 0 "$RC"
    assert_contains "$how: warned" "$OUT" "::warning::could not put rollback.sh"
    assert_contains "$how: the deploy still started the release" "$EV" "docker compose"
    case $how in
        no-directory) ;;
        target-is-directory) assert_eq "$how: nothing put inside it" "" "$(ls -A "$HOME/goldenhour/scripts/rollback.sh")" ;;
        *) assert_contains "$how: old one kept" "$(installed)" "months old" ;;
    esac
    [[ $how = no-directory ]] || assert_eq "$how: nothing left over" "" "$(left_over)"
done

if command -v dash >/dev/null 2>&1; then
    echo "-- the install works when the login shell is plain sh (dash), not only bash"
    new_case
    OUT="$(dash "$CASE/deploy-script.sh" 2>&1)"
    RC=$?
    assert_eq "dash: exit 0" 0 "$RC"
    assert_contains "dash: installed" "$(installed)" "the tag copy"
    assert_not_contains "dash: nothing unknown to it" "$OUT" "not found"
else
    bad "dash is not installed: the plain sh case could not run"
fi

# ---- `docker compose up` fails ---------------------------------------------------------------------------------
# The pre-release point the real backup script would have left; STUB_CREATED (January) is older than it.
write_point() {
    local dir="$HOME/goldenhour-backups/pre-release"
    /bin/mkdir -p "$dir"
    echo "OLD nginx" > "$dir/v9.nginx.conf"
    echo "OLD compose" > "$dir/v9.docker-compose.yml"
    printf '{\n  "taken_at": "2026-06-01T10:00:00Z",\n  "nginx_conf": "v9.nginx.conf",\n  "compose_file": "v9.docker-compose.yml"\n}\n' > "$dir/v9.json"
}
conf() { cat "$HOME/goldenhour/nginx.conf"; }
compose() { cat "$HOME/goldenhour/docker-compose.yml"; }
RETRY="docker compose up -d --no-deps goldenhour-backend goldenhour-frontend"
PINNED_RETRY="docker compose up -d --no-deps --force-recreate goldenhour-backend goldenhour-frontend"

# check: health/smoke exit codes, and what the job must answer with something recreated.
for row in "0 0 3" "1 0 1" "0 1 1" "0 3 3" "3 0 3" "0 4 4"; do
    read -r health smoke want <<<"$row"
    for enforce in "" true; do
        label="up fails, health $health smoke $smoke, SMOKE_ENFORCE=${enforce:-unset}"
        echo "-- $label"
        new_case
        write_point
        export STUB_UP_RC=17 STUB_HEALTH_RC="$health" STUB_SMOKE_RC="$smoke" SMOKE_ENFORCE="$enforce"
        run_deploy
        assert_eq "$label: exit" "$want" "$RC"
        assert_contains "$label: the checks still ran" "$EV" "health --deploy --classify"
        assert_contains "$label: says up failed, with its code" "$OUT" "docker compose up failed (exit 17)"
        assert_not_contains "$label: never recorded" "$EV" "record"
        assert_eq "$label: the new nginx.conf stays" "NEW nginx" "$(conf)"
        if [[ "$want" = 1 && "$enforce" = true ]]; then
            assert_contains "$label: rolls back" "$EV" "rollback v9"
        else
            assert_not_contains "$label: no rollback" "$EV" "rollback"
            assert_contains "$label: says how to start it" "$OUT" "$RETRY"
        fi
    done
done

echo "-- up fails: the diagnostics are printed"
new_case
export STUB_UP_RC=1 STUB_NEW_STATUS=created
run_deploy
assert_contains "ps -a" "$OUT" "STUB PS -a"
assert_contains "backend state and error" "$OUT" "goldenhour-backend: created stub-error-of-goldenhour-backend"
assert_contains "frontend state and error" "$OUT" "goldenhour-frontend: created stub-error-of-goldenhour-frontend"
assert_not_contains "no secret" "$OUT" "$SECRET"

echo "-- up fails and the diagnostics fail too: the checks and the rollback still happen"
new_case
export STUB_UP_RC=1 STUB_PS_FAIL=1 STUB_INSPECT_FAIL=1 STUB_HEALTH_RC=1 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 1 (rolled back)" 1 "$RC"
assert_contains "says it could not inspect" "$OUT" "goldenhour-backend: could not inspect: Error: No such object"
assert_contains "checked" "$EV" "health --deploy --classify"
assert_contains "rolled back" "$EV" "rollback v9"

# Nothing recreated: whatever the checks say, the old release is serving.
for row in "0 0" "1 0" "0 1" "0 4"; do
    read -r health smoke <<<"$row"
    label="up fails, nothing recreated, health $health smoke $smoke, enforced"
    echo "-- $label"
    new_case
    write_point
    export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old STUB_HEALTH_RC="$health" STUB_SMOKE_RC="$smoke" SMOKE_ENFORCE=true
    run_deploy
    assert_eq "$label: exit 3" 3 "$RC"
    assert_not_contains "$label: no rollback" "$EV" "rollback"
    assert_not_contains "$label: not recorded" "$EV" "record"
    assert_eq "$label: nginx.conf put back" "OLD nginx" "$(conf)"
    assert_eq "$label: compose file put back" "OLD compose" "$(compose)"
    assert_contains "$label: says so" "$OUT" "goldenhour/nginx.conf (from v9.nginx.conf)"
    assert_contains "$label: says to re-run" "$OUT" "re-run this Deploy job"
    assert_not_contains "$label: no bare up suggested" "$OUT" "$RETRY"
done

echo "-- nothing recreated: nginx.conf keeps its inode (it is a single-file bind mount)"
new_case
write_point
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old
before="$(stat -c %i "$HOME/goldenhour/nginx.conf")"
run_deploy
assert_eq "same inode" "$before" "$(stat -c %i "$HOME/goldenhour/nginx.conf")"

echo "-- nothing recreated, BACKUP_DIR set: the point is read from there"
new_case
write_point
mv "$HOME/goldenhour-backups" "$CASE/elsewhere"
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old BACKUP_DIR="$CASE/elsewhere"
run_deploy
assert_eq "put back" "OLD nginx" "$(conf)"

echo "-- nothing recreated, but the containers are newer than the kept point (a re-run of a live tag): not put back"
new_case
write_point
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old STUB_CREATED=2026-06-01T10:00:01.5Z
run_deploy
assert_eq "exit 3" 3 "$RC"
assert_eq "left alone" "NEW nginx" "$(conf)"
assert_contains "says so" "$OUT" "Configuration NOT put back"

echo "-- nothing recreated, no rollback point: said, not guessed"
new_case
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old
run_deploy
assert_eq "exit 3" 3 "$RC"
assert_eq "left alone" "NEW nginx" "$(conf)"
assert_contains "says so" "$OUT" "Configuration NOT put back"

echo "-- nothing recreated, a point that saved no nginx.conf: says which file is still the new one"
new_case
write_point
rm "$HOME/goldenhour-backups/pre-release/v9.nginx.conf"
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old
run_deploy
assert_contains "warns" "$OUT" "no saved copy of nginx.conf"
assert_eq "compose still put back" "OLD compose" "$(compose)"

# Partial: anything recreated, or an old container no longer running, is NOT "nothing recreated".
for row in "new old" "old new" "stopped old" "old stopped"; do
    read -r backend frontend <<<"$row"
    label="up fails, backend $backend frontend $frontend"
    echo "-- $label, containers unhealthy, enforced: rolls back"
    new_case
    write_point
    export STUB_UP_RC=1 STUB_BACKEND="$backend" STUB_FRONTEND="$frontend" STUB_HEALTH_RC=1 SMOKE_ENFORCE=true
    run_deploy
    assert_eq "$label: exit 1" 1 "$RC"
    assert_contains "$label: rolled back" "$EV" "rollback v9"
    assert_eq "$label: config left for auto-rollback.sh" "NEW nginx" "$(conf)"
done

echo "-- the daemon is away as up fails and back for the checks: the untouched release is not rolled back"
new_case
write_point
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old STUB_DOWN_UNTIL_CHECKS=1 STUB_SMOKE_RC=1 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 3" 3 "$RC"
assert_not_contains "no rollback" "$EV" "rollback"
assert_eq "put back" "OLD nginx" "$(conf)"
assert_contains "one readable line" "$OUT" "goldenhour-backend: could not inspect:  Cannot connect to the Docker daemon"

echo "-- an old container that stops after the first look is not 'nothing recreated'"
new_case
write_point
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old STUB_STOPS_LATE=1 STUB_HEALTH_RC=1 SMOKE_ENFORCE=true
run_deploy
assert_eq "exit 1" 1 "$RC"
assert_contains "rolled back" "$EV" "rollback v9"

for newer in BACKEND FRONTEND; do
    echo "-- nothing recreated but only the $newer container is newer than the point: not put back"
    new_case
    write_point
    export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old "STUB_CREATED_$newer=2026-07-01T00:00:00Z"
    run_deploy
    assert_eq "$newer newer: left alone" "NEW nginx" "$(conf)"
    assert_contains "$newer newer: says so" "$OUT" "Configuration NOT put back"
done

echo "-- a put-back that leaves a file cut short: says it may be incomplete and gives the command"
new_case
write_point
# shellcheck disable=SC2016 # the stub expands its own variables
printf '#!/bin/bash\n[[ "${@: -1}" != */goldenhour/nginx.conf ]] || { printf O > "${@: -1}"; exit 1; }\nexec /bin/cp "$@"\n' > "$CASE/bin/cp"
chmod +x "$CASE/bin/cp"
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old
run_deploy
assert_eq "exit 3" 3 "$RC"
assert_contains "incomplete" "$OUT" "$HOME/goldenhour/nginx.conf may be incomplete"
assert_contains "do not restart" "$OUT" "Do not restart anything"
assert_contains "the exact command" "$OUT" "cp $HOME/goldenhour-backups/pre-release/v9.nginx.conf $HOME/goldenhour/nginx.conf"
assert_not_contains "no claim that it is the new one" "$OUT" "is still v9's"

echo "-- a cp that says it worked but wrote something else is caught too"
new_case
write_point
# shellcheck disable=SC2016 # the stub expands its own variables
printf '#!/bin/bash\n[[ "${@: -1}" != */goldenhour/nginx.conf ]] || { printf O > "${@: -1}"; exit 0; }\nexec /bin/cp "$@"\n' > "$CASE/bin/cp"
chmod +x "$CASE/bin/cp"
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old
run_deploy
assert_contains "incomplete" "$OUT" "may be incomplete"

for enforce in "" true; do
    echo "-- the pull fails, SMOKE_ENFORCE=${enforce:-unset}: put back, red with the pull's code, nothing else"
    new_case
    write_point
    export STUB_PULL_RC=18 STUB_BACKEND=old STUB_FRONTEND=old SMOKE_ENFORCE="$enforce"
    run_deploy
    assert_eq "pull fails: exit" 18 "$RC"
    assert_eq "pull fails: nginx.conf put back" "OLD nginx" "$(conf)"
    assert_eq "pull fails: compose put back" "OLD compose" "$(compose)"
    assert_not_contains "pull fails: no up" "$EV" "compose up"
    assert_not_contains "pull fails: no checks" "$EV" "health"
    assert_not_contains "pull fails: no rollback" "$EV" "rollback"
done

echo "-- up hangs: stopped at the limit, a settle wait, then the checks and the rollback"
new_case
sed -i 's/^UP_LIMIT_SECONDS=.*/UP_LIMIT_SECONDS=1/' "$CASE/deploy-script.sh"
export STUB_UP_HANGS=1 STUB_HEALTH_RC=1 SMOKE_ENFORCE=true
started=$SECONDS
run_deploy
assert_eq "cut off by the limit, not by the stub finishing" 1 "$((SECONDS - started < 20 ? 1 : 0))"
assert_eq "exit 1 (rolled back)" 1 "$RC"
assert_contains "says the limit" "$OUT" "did not finish within 1 s"
assert_eq "waits 60 s, longer than the 40 s stop, before it looks" "sleep 60" "$(grep -B1 '^docker compose ps$' <<<"${EV//docker compose ps -a/docker compose ps}" | head -n 1)"
assert_contains "rolled back" "$EV" "rollback v9"
assert_contains "the limit in the real script" "$(cat "$REPO/.github/workflows/deploy.yml")" "UP_LIMIT_SECONDS=180"

echo "-- half-made replacements are removed before the rollback, and nothing else is"
new_case
export STUB_UP_RC=1 STUB_HEALTH_RC=1 SMOKE_ENFORCE=true
export STUB_NAMES="0123456789ab_goldenhour-backend ba9876543210_goldenhour-frontend goldenhour-backend 0123456789ab_goldenhour-db other"
run_deploy
assert_contains "backend leftover" "$EV" "docker rm 0123456789ab_goldenhour-backend"
assert_contains "frontend leftover" "$EV" "docker rm ba9876543210_goldenhour-frontend"
assert_eq "only those two names (the stub lists them each time it is asked)" \
    "docker rm 0123456789ab_goldenhour-backend
docker rm ba9876543210_goldenhour-frontend" "$(grep '^docker rm ' "$EVENTS" | sort -u)"
before_checks="${EV%%health --deploy*}"
assert_contains "removed before up" "${before_checks%%docker compose up*}" "docker rm 0123456789ab_goldenhour-backend"
assert_contains "removed after the failed up, before the checks" "${before_checks#*docker compose up}" "docker rm 0123456789ab_goldenhour-backend"
after_checks="${EV#*health --deploy}"
assert_contains "and again after the checks, before the rollback" "${after_checks%%rollback v9*}" "docker rm 0123456789ab_goldenhour-backend"

echo "-- the daemon is away just after a failed up: removed once it answers, and before the next run's up"
new_case
export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old STUB_PS_DOWN=1 STUB_NAMES=0123456789ab_goldenhour-backend
write_point
run_deploy
assert_contains "removed after the checks" "${EV#*health --deploy}" "docker rm 0123456789ab_goldenhour-backend"
new_case
export STUB_NAMES=0123456789ab_goldenhour-backend
run_deploy
assert_eq "exit 0" 0 "$RC"
assert_contains "a good run removes it before its up" "${EV%%docker compose up*}" "docker rm 0123456789ab_goldenhour-backend"
assert_eq "and only there" 1 "$(grep -c '^docker rm ' "$EVENTS")"

echo "-- an exited container of that name shape is left: it has run, and may be the only one with its logs"
new_case
export STUB_UP_RC=1 STUB_EXITED_NAMES=0123456789ab_goldenhour-backend
run_deploy
assert_not_contains "not removed" "$EV" "docker rm"
echo "-- an up that ignores TERM is killed 10 s later (137), and waited for like a 124"
new_case
sed -i 's/^UP_LIMIT_SECONDS=.*/UP_LIMIT_SECONDS=1/' "$CASE/deploy-script.sh"
export STUB_UP_IGNORES_TERM=1
started=$SECONDS
run_deploy
assert_eq "killed, not left to finish" 1 "$((SECONDS - started < 25 ? 1 : 0))"
assert_contains "137" "$OUT" "docker compose up failed (exit 137)"
assert_contains "settles" "$EV" "sleep 60"

echo "-- a pull that hangs is stopped at its limit and puts the configuration back like any failed pull"
new_case
write_point
sed -i 's/^PULL_LIMIT_SECONDS=.*/PULL_LIMIT_SECONDS=1/' "$CASE/deploy-script.sh"
export STUB_PULL_HANGS=1 STUB_BACKEND=old STUB_FRONTEND=old SMOKE_ENFORCE=true
started=$SECONDS
run_deploy
assert_eq "cut off by the limit" 1 "$((SECONDS - started < 20 ? 1 : 0))"
assert_eq "exit 124" 124 "$RC"
assert_eq "put back" "OLD nginx" "$(conf)"
assert_not_contains "no up" "$EV" "compose up"
assert_not_contains "no checks" "$EV" "health"
assert_contains "the pull limit in the real script" "$(cat "$REPO/.github/workflows/deploy.yml")" "PULL_LIMIT_SECONDS=600"
# shellcheck disable=SC2016 # matched literally
assert_contains "the pull is killed if it ignores TERM" "$(cat "$REPO/.github/workflows/deploy.yml")" 'timeout --kill-after=10 "$PULL_LIMIT_SECONDS"'

echo "-- an up that fails on its own does not wait"
new_case
export STUB_UP_RC=1
run_deploy
assert_not_contains "no settle wait" "$EV" "sleep"

echo "-- the rollback's own up fails (exit 2, pin left): the exact next command"
new_case
export STUB_UP_RC=1 STUB_HEALTH_RC=1 SMOKE_ENFORCE=true STUB_ROLLBACK_RC=2 STUB_ROLLBACK_PIN=1
run_deploy
assert_eq "exit 2" 2 "$RC"
assert_contains "names it" "$OUT" "cd ~/goldenhour && $PINNED_RETRY"
assert_not_contains "not the unpinned one" "$OUT" "$RETRY"

echo "-- and a replacement the rollback left half-made is removed before that command is given"
new_case
export STUB_UP_RC=1 STUB_HEALTH_RC=1 SMOKE_ENFORCE=true STUB_ROLLBACK_RC=2 STUB_ROLLBACK_PIN=1 STUB_NAMES=0123456789ab_goldenhour-backend
run_deploy
assert_contains "removed after the rollback" "${EV#*rollback v9}" "docker rm 0123456789ab_goldenhour-backend"

echo "-- the rollback refuses (exit 2, no pin) after a failed up: how to start the release"
new_case
export STUB_UP_RC=1 STUB_HEALTH_RC=1 SMOKE_ENFORCE=true STUB_ROLLBACK_RC=2
run_deploy
assert_eq "exit 2" 2 "$RC"
assert_contains "names it" "$OUT" "cd ~/goldenhour && $RETRY"

echo "-- a good up: a broken release says nothing about restarting"
new_case
export STUB_SMOKE_RC=1
run_deploy
assert_not_contains "no NEXT line" "$OUT" "NEXT:"

if command -v dash >/dev/null 2>&1; then
    echo "-- under dash: nothing recreated, and a partial failure"
    new_case
    write_point
    export STUB_UP_RC=1 STUB_BACKEND=old STUB_FRONTEND=old SMOKE_ENFORCE=true
    OUT="$(dash "$CASE/deploy-script.sh" 2>&1)"
    RC=$?
    assert_eq "dash: exit 3" 3 "$RC"
    assert_eq "dash: put back" "OLD nginx" "$(conf)"
    assert_not_contains "dash: nothing unknown to it" "$OUT" "not found"
    new_case
    export STUB_UP_RC=1 STUB_HEALTH_RC=1 SMOKE_ENFORCE=true
    OUT="$(dash "$CASE/deploy-script.sh" 2>&1)"
    RC=$?
    assert_eq "dash: partial rolls back" 1 "$RC"
    assert_contains "dash: rolled back" "$(cat "$EVENTS")" "rollback v9"
fi

echo "-- the secret never appears in any output"
assert_not_contains "last run's output has no password" "$OUT" "$SECRET"

finish_tests
