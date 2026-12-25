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

# When a container cannot be recorded, only what is safe either way is pinned: exit 0, no half-written file, and
# the ledger (if any) never holds a wrong entry for that container.
for how in NOT_RUNNING NO_DIGEST; do
    for who in goldenhour-backend "goldenhour-backend goldenhour-frontend"; do
        echo "-- $how: $who"
        new_case
        export "$how=$who"
        run_record
        assert_eq "exit 0" 0 "$RC"
        assert_file_missing "no .partial left" "$L.partial"
        assert_eq "no entry for the backend" "null" \
            "$(if [[ -f "$L" ]]; then jq -r '.containers["goldenhour-backend"]' "$L"; else echo null; fi)"
    done
done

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

finish_tests
