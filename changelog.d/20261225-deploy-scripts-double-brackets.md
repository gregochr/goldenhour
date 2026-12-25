### Fixed — a badly written seconds setting or an unreadable clock can no longer pass or roll back a release

Writing a seconds setting with a leading zero used to break the deploy scripts. With `SMOKE_RETRY_SECONDS=08`
the post-deploy smoke check sent nothing and reported success. With `SMOKE_DEADLINE_SECONDS=09` it reported the
release as broken, which can roll a good release back. With `ROLLBACK_DEADLINE_SECONDS=08` the automatic rollback
put back the old `nginx.conf` and `docker-compose.yml` and wrote the image pin, then stopped before
`docker compose up` and asked for manual action. `08` now means 8. A value with too many digits to hold is
refused, by the rollback with its usual banner and error annotation.

If `date +%s` does not answer with a number, the smoke check now ends as inconclusive (unless it has already found
the release broken) and the rollback refuses to start. A rollback already under way carries on, timed by the
shell's own count. The smoke check also no longer passes when a probe started but never reported, or when no
request was sent.

`post-deploy-smoke.sh`, `auto-rollback.sh`, `test/auto-rollback.test.sh`, `test/deploy-yml.test.sh`,
`test/extract-deploy-script.sh` and `test/post-deploy-smoke.test.sh` (all under `scripts/`) now test with `[[` where
they used `[`. Other scripts and the deploy job itself still use `[`.
