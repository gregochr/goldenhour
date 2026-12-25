### Changed — the release workflow runs only pinned third-party code

The Docker and SSH actions in the release workflow, and the metadata action in the Dependabot workflow, are now
named by full commit SHA (the same commits the last release ran), and the program the SSH action downloads at run
time is pinned to the version it was already fetching. Dependabot now proposes action updates, and none of them
merges by itself: auto-merge is limited to PRs that change only the Maven and npm manifests. CI also installs Chromium with
the locked Playwright, installs `diff-cover` from wheels only, and ShellChecks the remaining script folders.
