#!/bin/bash
# Tests for scripts/mvn-retry.sh: a transient transfer failure is retried, a real failure is not.
# A fake build command prints a scripted log and exits with a scripted code, counting its runs.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPTS="$(cd "$HERE/.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export WORK

# The fake build: run N prints $WORK/out.N (else out.last) and exits with the Nth line of $WORK/rc (else the last).
cat > "$WORK/fake-mvn" <<'FAKE'
#!/bin/bash
n=$(( $(cat "$WORK/count" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "$WORK/count"
cat "$WORK/out.$n" 2>/dev/null || cat "$WORK/out.last"
code="$(sed -n "${n}p" "$WORK/rc")"
[ -n "$code" ] || code="$(tail -n1 "$WORK/rc")"
exit "$code"
FAKE
cat > "$WORK/fake-sleep" <<'FAKE'
#!/bin/bash
echo "$1" >> "$WORK/sleeps"
# A cap, so a script that retries past every limit fails its case instead of hanging the job.
[[ "$(wc -l < "$WORK/sleeps")" -lt 20 ]] || kill "$PPID"
FAKE
chmod +x "$WORK/fake-mvn" "$WORK/fake-sleep"

TRANSFER_429='[ERROR] Could not transfer artifact org.apache.maven.surefire:surefire-junit-platform:pom:3.5.6 from/to central (https://repo.maven.apache.org/maven2): status code: 429, reason phrase: Too Many Requests (429)'

reset_case() {
    rm -f "$WORK"/count "$WORK"/out.*
    : > "$WORK/sleeps"
}

# run_case RC...: the exit code of each run. Sets OUT, RC, RUNS, SLEEPS.
run_case() {
    printf '%s\n' "$@" > "$WORK/rc"
    OUT="$(MVN_RETRY_SLEEP="$WORK/fake-sleep" MVN_RETRY_DELAY=7 bash "$SCRIPTS/mvn-retry.sh" "$WORK/fake-mvn" 2>&1)"
    RC=$?
    RUNS="$(cat "$WORK/count")"
    SLEEPS="$(tr '\n' ' ' < "$WORK/sleeps" 2>/dev/null)"
}

reset_case
echo "$TRANSFER_429" > "$WORK/out.1"
echo "BUILD SUCCESS" > "$WORK/out.2"
run_case 1 0
assert_eq "429 then success: exits 0" "0" "$RC"
assert_eq "429 then success: ran twice" "2" "$RUNS"
assert_eq "429 then success: backed off 7s once" "7 " "$SLEEPS"

reset_case
echo "$TRANSFER_429" > "$WORK/out.last"
run_case 1
assert_eq "persistent 429: gives up with Maven's code" "1" "$RC"
assert_eq "persistent 429: three attempts" "3" "$RUNS"
assert_eq "persistent 429: linear backoff" "7 14 " "$SLEEPS"
assert_contains "persistent 429: says it stopped" "$OUT" "not retrying further"

reset_case
printf '%s\n%s\n' "[ERROR] COMPILATION ERROR :" "$TRANSFER_429" > "$WORK/out.last"
run_case 1
assert_eq "compile error: not retried" "1" "$RUNS"
assert_eq "compile error: Maven's code kept" "1" "$RC"

reset_case
printf '%s\n%s\n' "[ERROR] Tests run: 5, Failures: 1, Errors: 0, Skipped: 0" "$TRANSFER_429" > "$WORK/out.last"
run_case 1
assert_eq "test failure: not retried" "1" "$RUNS"

reset_case
echo "[ERROR] Could not transfer artifact a:b:pom:1 from/to central: status code: 404, reason phrase: Not Found" > "$WORK/out.last"
run_case 1
assert_eq "404 transfer failure: not retried" "1" "$RUNS"

reset_case
echo "[ERROR] BUILD FAILURE: something else" > "$WORK/out.last"
run_case 3
assert_eq "unrelated failure: not retried" "1" "$RUNS"
assert_eq "unrelated failure: exit code passed through" "3" "$RC"

reset_case
echo "BUILD SUCCESS" > "$WORK/out.last"
run_case 0
assert_eq "success: one run" "1" "$RUNS"
assert_eq "success: exit 0" "0" "$RC"

reset_case
echo "$TRANSFER_429" > "$WORK/out.last"
printf '1\n' > "$WORK/rc"
MVN_RETRY_ATTEMPTS=2 MVN_RETRY_SLEEP="$WORK/fake-sleep" bash "$SCRIPTS/mvn-retry.sh" "$WORK/fake-mvn" > /dev/null 2>&1
assert_eq "MVN_RETRY_ATTEMPTS is honoured" "2" "$(cat "$WORK/count")"

RECOVERED='[WARNING] Could not transfer metadata org.x:y/maven-metadata.xml from/to central (https://repo.maven.apache.org/maven2): Connection reset'

reset_case
printf '%s\n%s\n' "$RECOVERED" "[ERROR] Failed to execute goal org.jacoco:jacoco-maven-plugin:0.8.12:check (check) on project goldenhour: Coverage checks have not been met." > "$WORK/out.last"
run_case 1
assert_eq "recovered warning then jacoco failure: not retried" "1" "$RUNS"

reset_case
printf '%s\n%s\n' "$RECOVERED" "[ERROR] You have 3 Checkstyle violations. The maximum number of allowed violations is 0." > "$WORK/out.last"
run_case 1
assert_eq "recovered warning then checkstyle failure: not retried" "1" "$RUNS"

reset_case
printf '%s\n%s\n' "$RECOVERED" "[ERROR] Failed to execute goal com.github.spotbugs:spotbugs-maven-plugin:4.8:check (default) on project goldenhour: BugInstance size is 2" > "$WORK/out.last"
run_case 1
assert_eq "recovered warning then SpotBugs failure: not retried" "1" "$RUNS"

reset_case
printf '%s\n%s\n' "$RECOVERED" "[ERROR] Failed to execute goal some:plugin:1:run: something unrecognised failed" > "$WORK/out.last"
run_case 1
assert_eq "recovered warning then unrecognised failure: not retried" "1" "$RUNS"

reset_case
echo "[ERROR] Failed to execute goal on project goldenhour: Could not transfer artifact a:b:jar:1 from/to central: Connection reset" > "$WORK/out.last"
run_case 1
assert_eq "genuine [ERROR] connection reset: still retried" "3" "$RUNS"

# A passing build prints the zero-count lines of the checks bound into the lifecycle; they are not failures,
# so a 429 after them (PR 1981: surefire-junit-platform:pom, E2E job) must still be retried.
PASSING_CHECKS='[INFO] You have 0 Checkstyle violations.
[INFO] BugInstance size is 0
[INFO] Tests run: 12, Failures: 0, Errors: 0, Skipped: 0
[INFO] All coverage checks have been met.'

reset_case
printf '%s\n%s\n' "$PASSING_CHECKS" "$TRANSFER_429" > "$WORK/out.1"
echo "BUILD SUCCESS" > "$WORK/out.2"
run_case 1 0
assert_eq "clean checkstyle/spotbugs/tests then 429: retried" "2" "$RUNS"
assert_eq "clean checkstyle/spotbugs/tests then 429: exits 0" "0" "$RC"

reset_case
printf '%s\n%s\n' "[ERROR] You have 3 Checkstyle violations." "$TRANSFER_429" > "$WORK/out.last"
run_case 1
assert_eq "non-zero checkstyle violations beside a 429: not retried" "1" "$RUNS"

reset_case
printf '%s\n%s\n' "[ERROR] You have 10 Checkstyle violations." "$TRANSFER_429" > "$WORK/out.last"
run_case 1
assert_eq "ten checkstyle violations beside a 429: not retried" "1" "$RUNS"

# The two settings are checked before anything runs. Every run of the command below fails on a 429.
# run_setting VAR VALUE: sets OUT, RC, RUNS, SLEEPS.
run_setting() {
    reset_case
    echo "$TRANSFER_429" > "$WORK/out.last"
    echo 1 > "$WORK/rc"
    OUT="$(env MVN_RETRY_SLEEP="$WORK/fake-sleep" "$1=$2" bash "$SCRIPTS/mvn-retry.sh" "$WORK/fake-mvn" 2>&1)"
    RC=$?
    RUNS="$(cat "$WORK/count" 2>/dev/null || echo 0)"
    SLEEPS="$(tr '\n' ' ' < "$WORK/sleeps")"
}

# assert_refused VAR VALUE: exit 2, a message naming the setting and the value, and the command never run.
assert_refused() {
    run_setting "$1" "$2"
    assert_eq "$1='$2': exits 2" "2" "$RC"
    assert_eq "$1='$2': the command never runs" "0" "$RUNS"
    assert_contains "$1='$2': says why" "$OUT" "$1 must be"
    assert_contains "$1='$2': shows the value" "$OUT" "got '$2'"
}

assert_refused MVN_RETRY_ATTEMPTS abc
assert_refused MVN_RETRY_ATTEMPTS 0
assert_refused MVN_RETRY_ATTEMPTS 00
assert_refused MVN_RETRY_ATTEMPTS -1
assert_refused MVN_RETRY_DELAY abc
assert_refused MVN_RETRY_DELAY -1

run_setting MVN_RETRY_ATTEMPTS ""
assert_eq "empty attempts: the default three" "3" "$RUNS"
assert_eq "empty attempts: default delay" "60 120 " "$SLEEPS"

run_setting MVN_RETRY_ATTEMPTS 08
assert_eq "attempts 08 is eight, not octal" "8" "$RUNS"

run_setting MVN_RETRY_DELAY ""
assert_eq "empty delay: the default sixty" "60 120 " "$SLEEPS"

run_setting MVN_RETRY_DELAY 0
assert_eq "delay 0 is allowed" "0 0 " "$SLEEPS"
assert_eq "delay 0: still three attempts" "3" "$RUNS"

run_setting MVN_RETRY_DELAY 08
assert_eq "delay 08 is eight, not octal" "8 16 " "$SLEEPS"

bash "$SCRIPTS/mvn-retry.sh" > /dev/null 2>&1
assert_eq "no command: usage error 2" "2" "$?"

finish_tests
