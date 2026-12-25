### Changed — the deploy scripts use `[[`

`post-deploy-smoke.sh` and `auto-rollback.sh` now test with `[[` rather than `[`, as do three test scripts.
Numbers that come from outside (the retry interval, the cache `max-age` header and the two migration versions)
are still read as decimal: inside `[[` a leading zero would have meant octal, which would have failed a good
release's smoke check or hidden a schema change from the rollback banner. New shell tests pin those cases.
