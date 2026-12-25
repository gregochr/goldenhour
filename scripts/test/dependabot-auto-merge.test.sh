#!/bin/bash
# Tests for .github/workflows/dependabot-auto-merge.yml: a PR that changes anything outside backend/ and frontend/
# (a GitHub Actions bump, grouped or not) must never be merged without a person, and must not even run the
# third-party fetch-metadata action. The file check's own script is run here against a stub gh.

# SC2016: the single-quoted needles are matched literally.
# shellcheck disable=SC2016
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
WF="${REPO}/.github/workflows/dependabot-auto-merge.yml"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# One step of the workflow, from its "- name:" line to the next step.
step() { awk -v name="      - name: $1" '$0 == name { on = 1; print; next } on && /^      - name:/ { exit } on { print }' "$WF"; }

FILES_STEP="$(step 'Check that only application dependencies changed')"
printf '%s\n' "$FILES_STEP" | awk '/^        run: \|/ { on = 1; next } on && /^        env:/ { exit } on { sub(/^          /, ""); print }' > "$TMP/check.sh"
assert_contains "the file check was extracted" "$(cat "$TMP/check.sh")" "pulls/\${PR_NUMBER}/files"
assert_contains "it paginates" "$(cat "$TMP/check.sh")" "gh api --paginate"
assert_contains "a renamed file's old name counts" "$(cat "$TMP/check.sh")" "previous_filename"

mkdir "$TMP/bin"
cat > "$TMP/bin/gh" <<'STUB'
#!/bin/bash
cat "$STUB_FILES"
exit "${STUB_RC:-0}"
STUB
chmod +x "$TMP/bin/gh"

# check_files FILE... : sets VERDICT and RC
check_files() {
    printf '%s\n' "$@" | sed '/^$/d' > "$TMP/files"
    : > "$TMP/out"
    PATH="$TMP/bin:$PATH" STUB_FILES="$TMP/files" GITHUB_OUTPUT="$TMP/out" REPO=o/r PR_NUMBER=1 \
        bash "$TMP/check.sh" > /dev/null 2>&1
    RC=$?
    VERDICT="$(sed -n 's/^dependencies_only=//p' "$TMP/out")"
}

check_files frontend/package.json frontend/package-lock.json
assert_eq "an npm bump may auto-merge" true "$VERDICT"
check_files backend/pom.xml
assert_eq "a Maven bump may auto-merge" true "$VERDICT"
check_files .github/workflows/deploy.yml
assert_eq "an action bump may not" false "$VERDICT"
check_files backend/pom.xml frontend/package.json .github/workflows/ci.yml
assert_eq "a grouped update that includes an action may not" false "$VERDICT"
check_files Dockerfile
assert_eq "a file outside the two folders may not" false "$VERDICT"
check_files ""
assert_eq "an empty file list may not" false "$VERDICT"
STUB_RC=1 check_files backend/pom.xml
assert_eq "a failed API call fails the step" 1 "$([ "$RC" -ne 0 ] && echo 1 || echo 0)"
assert_eq "and gives no verdict" "" "$VERDICT"

# The verdict is what gates the steps after it.
GATE="steps.files.outputs.dependencies_only == 'true'"
METADATA="$(step 'Fetch Dependabot metadata')"
MERGE="$(step 'Enable auto-merge for minor and patch updates')"
OFF="$(step 'Turn auto-merge off for a PR that needs a human merge')"
assert_contains "fetch-metadata runs only for a dependencies-only PR" "$METADATA" "&& $GATE"
assert_contains "auto-merge is enabled only for a dependencies-only PR" "$MERGE" "&& $GATE"
assert_contains "auto-merge is switched off otherwise" "$OFF" "|| steps.files.outputs.dependencies_only != 'true'"
assert_eq "only one step enables auto-merge" 1 "$(grep -c 'gh pr merge --auto' "$WF")"
line_of() { grep -n -m1 -F -- "$1" "$WF" | cut -d: -f1; }
assert_eq "the file check runs before the third-party action" 1 \
    "$([ "$(line_of 'id: files')" -lt "$(line_of 'uses: dependabot/fetch-metadata@')" ] && echo 1 || echo 0)"

assert_file_has "Dependabot keeps the action pins fresh" "${REPO}/.github/dependabot.yml" 'package-ecosystem: "github-actions"'

finish_tests
