#!/bin/bash
# Tests for `scripts/prod-health.sh --deploy --classify` (docs/engineering/engineering-gaps-plan.md, Phase 4, R2).
#
# The automatic rollback may only act on a RELEASE failure, never on a host problem, so the exit code
# has to tell them apart: 0 pass, 1 release (backend/frontend container), 3 infrastructure (database,
# cloudflared, Tailscale, the unreachable app). And without --classify nothing changes: any failure is
# exit 1 and the output is the same lines it always was (the daily morning run depends on that).

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

BIN="$(mktemp -d)"
trap 'rm -rf "$BIN"' EXIT

cat > "$BIN/docker" <<'EOF'
#!/bin/bash
printf '{"Service":"goldenhour-db","State":"running","Health":"%s"}\n' "$DB_HEALTH"
printf '{"Service":"goldenhour-backend","State":"running","Health":"%s"}\n' "$BE_HEALTH"
printf '{"Service":"goldenhour-frontend","State":"%s","Health":""}\n' "$FE_STATE"
EOF
cat > "$BIN/systemctl" <<'EOF'
#!/bin/bash
case "$1" in
    is-active) echo "$CF_STATE" ;;
    *) echo "" ;;
esac
EOF
cat > "$BIN/tailscale" <<'EOF'
#!/bin/bash
printf '{"BackendState":"%s"}\n' "$TS_STATE"
EOF
cat > "$BIN/curl" <<'EOF'
#!/bin/bash
printf '%s' "$APP_CODE"
EOF
printf '#!/bin/bash\nexit 0\n' > "$BIN/sleep"
chmod +x "$BIN"/*
export PATH="$BIN:$PATH" HEALTH_TIMEOUT=0 COMPOSE_DIR="$BIN"

healthy() {
    export DB_HEALTH=healthy BE_HEALTH=healthy FE_STATE=running CF_STATE=active TS_STATE=Running APP_CODE=401
}

# run_health ARGS...: sets RC and OUT
run_health() {
    OUT="$(bash "$SCRIPTS/prod-health.sh" "$@" 2>&1)"
    RC=$?
}

echo "-- everything healthy"
healthy
run_health --deploy --classify
assert_eq "classified: exit 0" 0 "$RC"
assert_contains "prints the class totals" "$OUT" "prod-health: release=0 infra=0"
run_health --deploy
assert_eq "plain --deploy: exit 0" 0 "$RC"
assert_not_contains "plain --deploy prints no class line" "$OUT" "release="

echo "-- the backend is unhealthy while the database is fine: a RELEASE failure"
healthy; export BE_HEALTH=unhealthy
run_health --deploy --classify
assert_eq "classified: exit 1" 1 "$RC"
assert_contains "counted as release" "$OUT" "release=1 infra=0"
run_health --deploy
assert_eq "plain --deploy: exit 1 as ever" 1 "$RC"

echo "-- the frontend is not running: a RELEASE failure"
healthy; export FE_STATE=exited
run_health --deploy --classify
assert_eq "classified: exit 1" 1 "$RC"

echo "-- the database is unhealthy: INFRASTRUCTURE, even though the backend is down with it"
healthy; export DB_HEALTH=unhealthy BE_HEALTH=unhealthy
run_health --deploy --classify
assert_eq "classified: exit 3" 3 "$RC"
assert_contains "counted as infra" "$OUT" "release=0 infra=1"
run_health --deploy
assert_eq "plain --deploy: still exit 1" 1 "$RC"

echo "-- cloudflared is down: INFRASTRUCTURE"
healthy; export CF_STATE=failed
run_health --deploy --classify
assert_eq "classified: exit 3" 3 "$RC"

echo "-- Tailscale needs login: INFRASTRUCTURE"
healthy; export TS_STATE=NeedsLogin
run_health --deploy --classify
assert_eq "classified: exit 3" 3 "$RC"

echo "-- the app answers 502 from outside: INFRASTRUCTURE (the container checks decide what counts as the release)"
healthy; export APP_CODE=502
run_health --deploy --classify
assert_eq "classified: exit 3" 3 "$RC"

echo "-- the app answers 200 with NO token: auth is broken, which only a release can do"
healthy; export APP_CODE=200
run_health --deploy --classify
assert_eq "classified: exit 1" 1 "$RC"
assert_contains "counted as release" "$OUT" "release=1 infra=0"

echo "-- a release failure outranks an infrastructure one"
healthy; export BE_HEALTH=unhealthy CF_STATE=failed
run_health --deploy --classify
assert_eq "classified: exit 1" 1 "$RC"
assert_contains "both counted" "$OUT" "release=1 infra=1"

echo "-- usage: --classify only makes sense with --deploy; --daily is never classified"
run_health --daily --classify
assert_eq "--daily --classify is a usage error" 2 "$RC"
run_health --classify
assert_eq "--classify alone is a usage error" 2 "$RC"
run_health --deploy --bogus
assert_eq "an unknown second argument is a usage error" 2 "$RC"

# The clock. $(( )) on a word, or on 08, ended the run with 1 ("release broken", so deploy.yml could roll a healthy
# release back), and an empty answer never ended the polling loop. `timeout` bounds the cases that once hung.
cat > "$BIN/date" <<'EOF2'
#!/bin/bash
if [ -n "${CLOCK_MARK:-}" ]; then
    [ -e "$CLOCK_MARK" ] && { printf '%s' "${CLOCK_SAYS-soon}"; exit 0; }
    : > "$CLOCK_MARK"
    exec /bin/date "$@"
fi
printf '%s' "${CLOCK_SAYS-soon}"
EOF2
chmod +x "$BIN/date"
run_bounded() {
    OUT="$(timeout 30 bash "$SCRIPTS/prod-health.sh" "$@" 2>&1)"
    RC=$?
}
healthy; export BE_HEALTH=unhealthy HEALTH_TIMEOUT=60
for says in soon '' '12 30' -5 99999999999999999999; do
    echo "-- a clock that answers '${says}': inconclusive (3), never 'release broken', never an endless loop"
    CLOCK_SAYS="$says" run_bounded --deploy --classify
    assert_eq "exit 3" 3 "$RC"
    assert_contains "says why" "$OUT" "could not read the clock (date +%s did not answer with a number of seconds)"
done
CLOCK_SAYS=soon run_bounded --deploy
assert_eq "without --classify it is 3 too" 3 "$RC"
CLOCK_SAYS=soon GITHUB_ACTIONS=true run_bounded --deploy --classify
assert_contains "and is annotated" "$OUT" "::error::prod-health: could not read the clock"
echo "-- a clock that stops answering part way: the loop still ends, with 3"
CLOCK_MARK="$BIN/mark.1" CLOCK_SAYS='' run_bounded --deploy --classify
assert_eq "exit 3" 3 "$RC"
echo "-- ...also when 'docker compose ps' itself is what keeps failing"
mv "$BIN/docker" "$BIN/docker.good"
printf '#!/bin/bash\nexit 1\n' > "$BIN/docker"
chmod +x "$BIN/docker"
CLOCK_MARK="$BIN/mark.2" CLOCK_SAYS='' run_bounded --deploy --classify
assert_eq "exit 3" 3 "$RC"
mv "$BIN/docker.good" "$BIN/docker"
echo "-- a clock that answers 08 is the number 8, not an arithmetic error"
export HEALTH_TIMEOUT=2
CLOCK_SAYS=08 run_bounded --deploy --classify
assert_eq "the unhealthy backend is what is reported" 1 "$RC"
assert_contains "by the check itself" "$OUT" "timed out after 2s"
echo "-- a clock that stands still: the loop ends on the shell's own count"
CLOCK_SAYS=1000 run_bounded --deploy --classify
assert_eq "exit 1, the backend really is unhealthy" 1 "$RC"
assert_contains "timed out" "$OUT" "timed out after 2s"


# HEALTH_TIMEOUT comes from the environment and is used as arithmetic. 08 or a word ended the run with 1,
# "release broken", on a healthy host.
/bin/rm "$BIN/date"
healthy
for t in 08 09 soon -5 "a[\$(touch $BIN/PWNED)]" 99999999999999999999; do
    echo "-- HEALTH_TIMEOUT='${t}' with everything healthy"
    HEALTH_TIMEOUT="$t" run_bounded --deploy --classify
    assert_eq "exit 0" 0 "$RC"
    assert_not_contains "no arithmetic error" "$OUT" "value too great"
    assert_file_missing "nothing in it was run" "$BIN/PWNED"
done
HEALTH_TIMEOUT=soon run_bounded --deploy
assert_contains "says what it used" "$OUT" "HEALTH_TIMEOUT='soon' is not a whole number of seconds; using 180"
HEALTH_TIMEOUT=1234567890 run_bounded --deploy
assert_contains "ten digits is refused too" "$OUT" "HEALTH_TIMEOUT='1234567890' is not a whole number of seconds; using 180"
echo "-- 010 is ten seconds, not eight"
export BE_HEALTH=unhealthy
# shellcheck disable=SC2016
printf '#!/bin/bash\nn=$(( $(cat "%s" 2>/dev/null || echo 0) + 100 ))\necho "$n" | tee "%s"\n' "$BIN/tick" "$BIN/tick" > "$BIN/date"
chmod +x "$BIN/date"
HEALTH_TIMEOUT=010 run_bounded --deploy --classify
assert_contains "read as decimal" "$OUT" "timed out after 10s"
echo "-- what is used instead really is 180"
HEALTH_TIMEOUT=soon run_bounded --deploy --classify
assert_contains "180" "$OUT" "timed out after 180s"

finish_tests
