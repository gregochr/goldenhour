#!/bin/bash
# Tests for .github/workflows/dependabot-auto-merge.yml: a PR that changes anything but the Maven and npm manifests
# (a GitHub Actions bump, grouped or not) must never be merged without a person, and must not even run the
# third-party fetch-metadata action. The steps' own scripts are run here against a stub gh.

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

# The script of a step's `run: |` block.
run_of() { step "$1" | awk '/^        run: \|/ { on = 1; next } on && /^        [a-z]/ { exit } on { sub(/^          /, ""); print }'; }
# A step's `if:` as one line, whether written inline or folded.
if_of() {
    step "$1" | awk '/^        if:/ { sub(/^        if: */, ""); if ($0 == ">-") { folded = 1; next } print; exit }
        folded && /^          / { sub(/^ +/, ""); printf "%s%s", sep, $0; sep = " "; next } folded { exit }'
}

run_of 'Check that only application dependencies changed' > "$TMP/check.sh"
assert_contains "the file check was extracted" "$(cat "$TMP/check.sh")" "pulls/\${PR_NUMBER}/files"
assert_contains "it paginates" "$(cat "$TMP/check.sh")" "gh api --paginate"
assert_contains "a renamed file's old name counts" "$(cat "$TMP/check.sh")" "previous_filename"

mkdir "$TMP/bin"
cat > "$TMP/bin/gh" <<'STUB'
#!/bin/bash
echo "$*" >> "$STUB_CALLS"
case "$1 $2" in
    "pr view") echo "${STUB_ENABLED:-false}" ;;
    "api --paginate") cat "$STUB_FILES" ;;
esac
exit "${STUB_RC:-0}"
STUB
chmod +x "$TMP/bin/gh"
export STUB_CALLS="$TMP/calls"

# The author check: whole logins only.
run_of 'Check that only Dependabot has pushed' > "$TMP/authors.sh"
check_authors() {
    printf '%s\n' "$@" > "$TMP/files"
    : > "$TMP/out"
    PATH="$TMP/bin:$PATH" STUB_FILES="$TMP/files" GITHUB_OUTPUT="$TMP/out" REPO=o/r PR_NUMBER=1 \
        bash "$TMP/authors.sh" > /dev/null 2>&1
    sed -n 's/^only_dependabot=//p' "$TMP/out"
}
assert_eq "Dependabot alone" true "$(check_authors 'dependabot[bot]')"
assert_eq "a second author" false "$(check_authors 'dependabot[bot]' someone)"
assert_eq "a login that only contains Dependabot's" false "$(check_authors 'not-dependabot[bot]')"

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
check_files backend/.mvn/wrapper/maven-wrapper.properties
assert_eq "a Maven wrapper bump may auto-merge" true "$VERDICT"
for f in .github/workflows/deploy.yml .github/actions/backend/x .github/actions/backend/pom.xml \
    backend/Dockerfile frontend/Dockerfile frontend/package.json.orig backend/mvnw Dockerfile; do
    check_files "$f"
    assert_eq "may not auto-merge: $f" false "$VERDICT"
done
check_files backend/pom.xml frontend/package.json .github/workflows/ci.yml
assert_eq "a grouped update that includes an action may not" false "$VERDICT"
check_files ""
assert_eq "an empty file list may not" false "$VERDICT"
STUB_RC=1 check_files backend/pom.xml
assert_eq "a failed API call fails the step" 1 "$([[ "$RC" -ne 0 ]] && echo 1 || echo 0)"
assert_eq "and gives no verdict" "" "$VERDICT"

# The conditions, whole: any clause removed or added must be looked at. A failed check leaves its output empty, so
# the turn-off step needs !cancelled() (without it a failure skips it and auto-merge stays on), and the two steps
# that act for the PR must NOT have a status function (they are skipped after a failure).
AUTHOR="steps.authors.outputs.only_dependabot == 'true'"
GATE="steps.files.outputs.dependencies_only == 'true'"
assert_eq "the job runs for Dependabot's PRs" "    if: github.event.pull_request.user.login == 'dependabot[bot]'" "$(grep -E '^    if:' "$WF")"
assert_eq "the author check always runs" "" "$(if_of 'Check that only Dependabot has pushed')"
assert_eq "the file check has no condition" "" "$(if_of 'Check that only application dependencies changed')"
assert_eq "fetch-metadata's condition" "$AUTHOR && $GATE" "$(if_of 'Fetch Dependabot metadata')"
assert_eq "the enable condition" "$AUTHOR && $GATE && steps.metadata.outputs.update-type != 'version-update:semver-major'" \
    "$(if_of 'Enable auto-merge for minor and patch updates')"
assert_eq "the turn-off condition, which survives a failed check" \
    "!cancelled() && (steps.authors.outputs.only_dependabot != 'true' || steps.files.outputs.dependencies_only != 'true')" \
    "$(if_of 'Turn auto-merge off for a PR that needs a human merge')"

# The two steps that change the PR, run against the stub.
run_merge_step() { # STEP_NAME AUTO_MERGE_ENABLED
    run_of "$1" > "$TMP/step.sh"
    : > "$STUB_CALLS"
    PATH="$TMP/bin:$PATH" STUB_ENABLED="$2" PR_URL=URL HEAD_SHA=abc123 bash "$TMP/step.sh" > /dev/null 2>&1
}
OFF='Turn auto-merge off for a PR that needs a human merge'
run_merge_step "$OFF" true
assert_contains "an enabled auto-merge is switched off" "$(cat "$STUB_CALLS")" "pr merge --disable-auto URL"
run_merge_step "$OFF" false
assert_not_contains "nothing to switch off" "$(cat "$STUB_CALLS")" "pr merge"
MERGE='Enable auto-merge for minor and patch updates'
run_merge_step "$MERGE" false
assert_eq "auto-merge is pinned to the checked head" "pr merge --auto --squash --match-head-commit abc123 URL" "$(cat "$STUB_CALLS")"
# shellcheck disable=SC2016
assert_contains "the head is the event's" "$(step "$MERGE")" 'HEAD_SHA: ${{ github.event.pull_request.head.sha }}'

# No second way to merge: one disable and one enable, however the flags are ordered.
CODE="$(grep -vE '^[[:space:]]*#' "$WF")"
assert_eq "two gh pr merge commands in all" 2 "$(printf '%s\n' "$CODE" | grep -c 'gh pr merge')"
assert_eq "one of them enables" 1 "$(printf '%s\n' "$CODE" | grep 'gh pr merge' | grep -cE '[[:space:]]--auto([[:space:]]|$)')"
assert_eq "no merge through the API" 0 "$(printf '%s\n' "$CODE" | grep -ciE 'auto_merge|enablePullRequestAutoMerge|mergePullRequest|/merge')"

line_of() { grep -n -m1 -F -- "$1" "$WF" | cut -d: -f1; }
CHECK_LINE="$(line_of 'id: files')"
ACTION_LINE="$(line_of 'uses: dependabot/fetch-metadata@')"
# Both must be found first: [[ reads an empty number as 0, which would pass the order check.
assert_eq "the file check step was found" 1 "$([[ -n "$CHECK_LINE" ]] && echo 1 || echo 0)"
assert_eq "the fetch-metadata step was found" 1 "$([[ -n "$ACTION_LINE" ]] && echo 1 || echo 0)"
assert_eq "the file check runs before the third-party action" 1 \
    "$([[ -n "$CHECK_LINE" && -n "$ACTION_LINE" && "$CHECK_LINE" -lt "$ACTION_LINE" ]] && echo 1 || echo 0)"

assert_file_has "Dependabot keeps the action pins fresh" "${REPO}/.github/dependabot.yml" 'package-ecosystem: "github-actions"'
assert_file_has "composite actions are covered too" "${REPO}/.github/dependabot.yml" '- "/.github/actions/*"'

finish_tests
