### Changed — release.sh waits 40 minutes for the changelog PR

v2.47.1's required checks took 19 minutes, past the old 15-minute limit, so the script stopped before tagging.
On timeout it now says that auto-merge stays on and to re-run `./release.sh <version>` once the PR has merged.
