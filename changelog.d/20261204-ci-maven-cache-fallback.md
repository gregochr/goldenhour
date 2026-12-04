### Changed — CI: the Maven cache survives a pom change, and the retry waits out Central's throttle

setup-java's `cache: maven` keys the dependency cache on the pom hash alone and never falls back, so every PR that
changed `backend/pom.xml` (every Dependabot bump) logged `maven cache is not found` and the Backend and E2E jobs
downloaded the whole tree cold at the same moment; on PR #2059 Maven Central answered HTTP 429 through every retry and
the E2E job died before any test. The Backend job is now the one saver, using `actions/cache` under setup-java's own key
shape with a prefix fallback to the nearest earlier pom, and E2E and the daily real-API smoke only restore (as a11y,
CodeQL and PIT already did), so a partial cache is never saved under an exact key. `scripts/mvn-retry.sh` now waits 60 s
then 120 s between attempts instead of 20 s and 40 s, which retried straight back into the throttle window.
`security-scan` is deliberately unchanged.
