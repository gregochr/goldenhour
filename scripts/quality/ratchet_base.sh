#!/bin/bash
# Usage: ratchet_base.sh <path-in-repo> <out-file>   (run from the repository root)
#
# Writes the base branch's copy of <path-in-repo> to <out-file> for the CI ratchet steps (ratchet_sum.py).
#
# Which base: on a pull_request run actions/checkout builds GitHub's merge commit (refs/pull/N/merge) when the run
# starts, so HEAD has two parents and HEAD^1 is the base-branch tip that merge was built on. That is the base the
# checked-out head must be compared with. Fetching origin/<base> later is a race: if another PR merges (and lowers
# the count) in between, the fresh base is lower than a head that never saw it, and a PR that raised nothing fails.
# A non-merge checkout falls back to origin/$BASE_REF, which it fetches.
#
# Exit codes: 0 base file written; 3 the base verifiably has no such file (the first PR to add it); any other
# non-zero is a git failure (a failed fetch, a bad ref) and must fail the step, never read as a first PR.
set -euo pipefail

if [[ "$#" -ne 2 ]]; then
    echo "usage: ratchet_base.sh <path-in-repo> <out-file>" >&2
    exit 2
fi
path="$1"
out="$2"

if git rev-parse -q --verify HEAD^2 >/dev/null; then
    base="HEAD^1"
    echo "ratchet base: HEAD^1 (merge parent $(git rev-parse HEAD^1))"
else
    : "${BASE_REF:?BASE_REF must name the base branch for a non-merge checkout}"
    git fetch --no-tags origin "$BASE_REF"
    base="origin/$BASE_REF"
    echo "ratchet base: $base"
fi

# The commit must resolve (a bad ref fails here, loudly); only then does a missing path mean "no base file".
git rev-parse --verify "$base^{commit}" >/dev/null
if git cat-file -e "$base:$path" 2>/dev/null; then
    git show "$base:$path" > "$out"
else
    echo "base has no $path (first PR)"
    exit 3
fi
