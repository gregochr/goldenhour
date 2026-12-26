#!/bin/bash
# Tests for scripts/record-deployed-images.sh: after a deploy it records each running image's ID and RepoDigest in
# the ledger that pre-release-backup.sh falls back to. It is non-fatal by design: it always exits 0.
#
# A stub `docker` answers the two inspect questions; there is no real Docker.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

CASES=()
cleanup_cases() {
    local d
    for d in "${CASES[@]}"; do rm -rf "$d"; done
}
trap cleanup_cases EXIT
ORIGINAL_PATH="$PATH"

# NOT_RUNNING / NO_DIGEST: space-separated container names the stub treats that way.
new_case() {
    CASE="$(mktemp -d)"
    CASES+=("$CASE")
    mkdir -p "$CASE/bin"
    cat > "$CASE/bin/docker" <<'EOT'
#!/bin/bash
name="${*: -1}"
case "$*" in
    *"{{.Image}}"*)
        case " ${NOT_RUNNING:-} " in *" $name "*) exit 1 ;; esac
        echo "sha256:id-$name" ;;
    *RepoDigests*)
        name="${name#sha256:id-}"
        case " ${NO_DIGEST:-} " in *" $name "*) exit 0 ;; esac
        echo "ghcr.io/x/$name@sha256:abc" ;;
esac
exit 0
EOT
    chmod +x "$CASE/bin/docker"
    export PATH="$CASE/bin:$ORIGINAL_PATH"
    export DEPLOYED_IMAGES_LEDGER="$CASE/data/deployed-images.json"
    export NOT_RUNNING="" NO_DIGEST=""
    L="$DEPLOYED_IMAGES_LEDGER"
}

run_record() {
    OUT="$(bash "$SCRIPTS/record-deployed-images.sh" 2>&1)"
    RC=$?
}

echo "-- both containers recorded"
new_case
run_record
assert_eq "exit 0" 0 "$RC"
assert_eq "backend image id" "sha256:id-goldenhour-backend" "$(jq -r '.containers["goldenhour-backend"].imageId' "$L")"
assert_eq "backend digest" "ghcr.io/x/goldenhour-backend@sha256:abc" \
    "$(jq -r '.containers["goldenhour-backend"].repoDigest' "$L")"
assert_eq "frontend digest" "ghcr.io/x/goldenhour-frontend@sha256:abc" \
    "$(jq -r '.containers["goldenhour-frontend"].repoDigest' "$L")"
assert_eq "two entries" 2 "$(jq '.containers | length' "$L")"
assert_file_missing "no .partial left" "$L.partial"
assert_contains "says where" "$OUT" "ledger written: $L"

echo "-- an earlier ledger is replaced"
export BACKEND_CONTAINER=other-backend
run_record
unset BACKEND_CONTAINER
assert_eq "exit 0" 0 "$RC"
assert_eq "new name recorded" "sha256:id-other-backend" "$(jq -r '.containers["other-backend"].imageId' "$L")"
assert_eq "old name gone" "null" "$(jq -r '.containers["goldenhour-backend"]' "$L")"

# A container that cannot be recorded must not lose the other's record. Its earlier entry, if any, is carried over:
# pre-release-backup.sh uses an entry only while the running image ID equals the recorded one, so an old entry can
# never pin the wrong build, and it is the fallback for exactly the image that has stopped reporting a digest.
entry() { jq -c --arg c "goldenhour-$1" '.containers[$c] // "none"' "$L"; }
OLD_BACKEND='{"imageId":"sha256:old-b","repoDigest":"ghcr.io/x/old-b@sha256:1"}'
seed_ledger() {
    mkdir -p "$(dirname "$L")"
    printf '{"recordedAt":"2000-01-01T00:00:00Z","containers":{"goldenhour-backend":%s,"gone":{}}}\n' \
        "$OLD_BACKEND" > "$L"
}
run_split() { # as run_record, but stdout and stderr apart
    OUT="$(bash "$SCRIPTS/record-deployed-images.sh" 2>"$CASE/err")"
    RC=$?
    ERR="$(cat "$CASE/err")"
}
for how in NOT_RUNNING NO_DIGEST; do
    echo "-- $how: backend, no earlier ledger"
    new_case
    export "$how=goldenhour-backend"
    run_split
    assert_eq "exit 0" 0 "$RC"
    assert_eq "frontend still recorded" '"ghcr.io/x/goldenhour-frontend@sha256:abc"' \
        "$(jq -c '.containers["goldenhour-frontend"].repoDigest' "$L" 2>/dev/null)"
    assert_eq "no backend entry" '"none"' "$(entry backend 2>/dev/null)"
    assert_contains "warns on stderr" "$ERR" "WARN: goldenhour-backend"
    assert_not_contains "not on stdout" "$OUT" "WARN"

    echo "-- $how: backend, with an earlier ledger"
    new_case
    seed_ledger
    export "$how=goldenhour-backend"
    run_split
    assert_eq "exit 0" 0 "$RC"
    assert_eq "earlier backend entry carried over" "$OLD_BACKEND" "$(entry backend)"
    assert_eq "frontend recorded" '"sha256:id-goldenhour-frontend"' \
        "$(jq -c '.containers["goldenhour-frontend"].imageId' "$L")"
    assert_eq "an entry for a container no longer asked about is dropped" null "$(jq -c .containers.gone "$L")"

    echo "-- $how: both: nothing is written"
    new_case
    seed_ledger
    cp "$L" "$CASE/before"
    export "$how=goldenhour-backend goldenhour-frontend"
    run_split
    assert_eq "exit 0" 0 "$RC"
    assert_eq "ledger unchanged" 0 "$(cmp -s "$CASE/before" "$L"; echo $?)"
    assert_contains "says so" "$OUT$ERR" "nothing to record"
    assert_file_missing "no .partial left" "$L.partial"
done

echo "-- an unreadable earlier ledger is ignored"
new_case
mkdir -p "$(dirname "$L")"
echo 'not json' > "$L"
export NOT_RUNNING=goldenhour-backend
run_record
assert_eq "exit 0" 0 "$RC"
assert_eq "frontend recorded" '"sha256:id-goldenhour-frontend"' \
    "$(jq -c '.containers["goldenhour-frontend"].imageId' "$L" 2>/dev/null)"

echo "-- the ledger write fails: still exit 0, and the earlier ledger is left alone"
new_case
mkdir -p "$(dirname "$L")"
echo '{"old":true}' > "$L"
printf '#!/bin/bash\nexit 1\n' > "$CASE/bin/python3"
chmod +x "$CASE/bin/python3"
run_record
assert_eq "exit 0" 0 "$RC"
assert_contains "warns" "$OUT" "ledger write failed"
assert_eq "ledger unchanged" '{"old":true}' "$(cat "$L")"

echo "-- both readable with an earlier ledger: the fresh entries win"
new_case
seed_ledger
RELEASE_VERSION=v9 run_record
assert_eq "fresh backend" '"sha256:id-goldenhour-backend"' "$(jq -c '.containers["goldenhour-backend"].imageId' "$L")"
assert_eq "records the release" v9 "$(jq -r .release "$L")"
RELEASE_VERSION="" run_record
assert_eq "no release, no key" null "$(jq -r .release "$L")"

finish_tests
