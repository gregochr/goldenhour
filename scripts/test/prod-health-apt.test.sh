#!/bin/bash
# Tests for the pending-updates check of `scripts/prod-health.sh --daily`: the counts it reads from apt's summary
# line. Every command the daily run calls on the host is a stub; only the "apt updates" line is asserted, because the
# reboot check reads this machine's own /var/run/reboot-required.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

BIN="$(mktemp -d)"
trap 'rm -rf "$BIN"' EXIT

printf '#!/bin/bash\nexit 0\n' > "$BIN/sleep"
printf '#!/bin/bash\nprintf 401\n' > "$BIN/curl"
printf '#!/bin/bash\necho active\n' > "$BIN/systemctl"
printf '#!/bin/bash\necho %s\n' "'{\"BackendState\":\"Running\"}'" > "$BIN/tailscale"
cat > "$BIN/docker" <<'EOT'
#!/bin/bash
echo '{"Service":"goldenhour-db","State":"running","Health":"healthy"}'
echo '{"Service":"goldenhour-backend","State":"running","Health":"healthy"}'
echo '{"Service":"goldenhour-frontend","State":"running","Health":""}'
EOT
cat > "$BIN/apt-get" <<'EOT'
#!/bin/bash
printf '%s\n' "$SIM"
EOT
chmod +x "$BIN"/*
export PATH="$BIN:$PATH" COMPOSE_DIR="$BIN"

summary() { printf '%s upgraded, 0 newly installed, 0 to remove and %s not upgraded.' "$1" "$2"; }
phased() { printf 'The following upgrades have been deferred due to phasing:\n  alpha beta\n'; }

# run SIM: sets OUT, ERR, APT (the check's own line)
run() {
    OUT="$(SIM="$1" bash "$SCRIPTS/prod-health.sh" --daily 2>"$BIN/err")"
    ERR="$(cat "$BIN/err")"
    APT="$(grep -E '^(ok |FAIL) apt updates:' <<<"$OUT")"
}

echo "-- nothing pending"
run "$(summary 0 0)"
assert_eq "ok" "ok  apt updates: no pending updates" "$APT"

# 08 and 09 are not numbers to [[ ]] unless read as decimal: a plain conversion reports "no pending updates" here.
for n in 1 08 09 010; do
    echo "-- ${n} installable"
    run "$(summary "$n" 0)"
    assert_contains "fails the run" "$APT" "FAIL apt updates: $((10#$n)) package(s) upgradable now"
    assert_not_contains "no arithmetic error" "$ERR" "value too great"
done

echo "-- 2 held back, both phased"
run "$(phased; summary 0 2)"
assert_contains "ok" "$APT" "ok  apt updates: nothing installable now; 2 deferred by Ubuntu phasing (alpha beta)"

echo "-- 08 held back, 2 of them phased: 6 are unexplained"
run "$(phased; summary 0 08)"
assert_contains "fails" "$APT" "FAIL apt updates: 6 held back for an unrecognised reason"

echo "-- 09 held back and no block names them"
run "$(summary 0 09)"
assert_contains "fails" "$APT" "FAIL apt updates: 9 held back for an unrecognised reason"

# The sed that pulls the counts out prints the whole line when it does not match. Stub it to do just that, and to
# hand back hostile text, on the two count expressions only.
REAL_SED="$(command -v sed)"
export REAL_SED
cat > "$BIN/sed" <<'EOT'
#!/bin/bash
case "$*" in
    *"upgraded,"* | *"not upgraded"*)
        if [ -n "${COUNT_SAYS:-}" ]; then cat >/dev/null; printf '%s' "$COUNT_SAYS"; exit 0; fi ;;
esac
exec "$REAL_SED" "$@"
EOT
chmod +x "$BIN/sed"
for says in "2 upgraded, 0 newly installed" soon "-1" "a[\$(touch $BIN/PWNED)]"; do
    echo "-- a count that reads '${says}'"
    COUNT_SAYS="$says" run "$(summary 1 0)"
    assert_contains "fails closed" "$APT" "FAIL apt updates: the counts in the 'apt-get -s upgrade' summary line"
    assert_contains "the run still ends properly" "$OUT" "prod-health: 6 checks,"
    assert_file_missing "nothing in it was run" "$BIN/PWNED"
done

finish_tests
