#!/bin/bash
# The Maven wrapper is only-script: mvnw installs Maven itself and no jar belongs in the repository. mvnw 3.4.0
# runs .mvn/wrapper/maven-wrapper.jar as its installer whenever the file exists, so a leftover 3.3.2 jar made
# ./mvnw fail with ClassNotFoundException on any machine without a cached Maven. CI restores a cached one and
# never saw it. Nothing here downloads or runs Maven.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
# shellcheck source=scripts/test/helpers.sh
source "${HERE}/helpers.sh"

assert_eq "the wrapper is only-script" only-script \
    "$(sed -n 's/^distributionType=//p' "$REPO/backend/.mvn/wrapper/maven-wrapper.properties" | tr -d '\r')"

if tracked="$(git -C "$REPO" ls-files -- ':(glob)**/maven-wrapper.jar')"; then
    assert_eq "no maven-wrapper.jar is tracked" "" "$tracked"
else
    bad "git ls-files failed, so tracked jars could not be checked"
fi

finish_tests
