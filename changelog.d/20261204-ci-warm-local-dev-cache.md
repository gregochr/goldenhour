### Engineering — Maven cache carries the local-dev profile

The Backend job now runs `dependency:go-offline -Plocal-dev` after `clean verify`, so the artifacts the E2E, a11y and real-api-smoke jobs need for the `local-dev` profile (notably `build-helper-maven-plugin`) are saved in the shared Maven cache. Those jobs previously fetched them cold from Maven Central on every run and hit HTTP 429.
