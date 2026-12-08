### Changed — Dependabot PRs that someone else has pushed to no longer auto-merge

The Dependabot auto-merge workflow now runs on every push to a Dependabot PR and checks the commit authors. If any commit is not Dependabot's, it switches auto-merge off, so the PR waits for the normal Codex review and a human merge. Before, auto-merge enabled at open stayed on after a human fix commit and merged on green CI, ahead of Codex (#2195). `@dependabot recreate` restores an all-Dependabot branch and re-enables auto-merge.
