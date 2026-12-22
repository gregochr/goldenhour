### Added — only one heavy build runs at a time on a machine

`scripts/with-build-lock.py` runs a command while holding a per-user lock, so parallel sessions and worktrees
queue for `clean verify`, the frontend coverage run, the E2E smoke and the local-dev package instead of running
them all at once. A build that cannot get the lock in time exits 75: not run, retry, neither a pass nor a fail.
CI and `release.sh` are unchanged.
