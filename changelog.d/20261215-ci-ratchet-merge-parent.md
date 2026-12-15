### Fixed — the ratchet steps compare against the base the PR was merged onto

The lint-suppressions and metrics-budget ratchet steps now read the base file from the first parent of the checked-out merge commit instead of a freshly fetched `origin/main`, so another PR merging mid-run no longer fails a PR that raised nothing. A non-merge checkout still fetches and uses `origin/<base>`.
