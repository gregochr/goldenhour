### Fixed — a badly written seconds setting can no longer pass or roll back a release

Writing a seconds setting with a leading zero used to break the deploy scripts. With `SMOKE_RETRY_SECONDS=08`
the post-deploy smoke check sent nothing and reported success. With `SMOKE_DEADLINE_SECONDS=09` it reported the
release as broken, which can roll a good release back. With `ROLLBACK_DEADLINE_SECONDS=08` the automatic rollback
stopped before doing anything. `08` now means 8. A value with too many digits to hold is refused. And whatever
the cause, a smoke check that ran no probe now ends as inconclusive instead of passing.

The deploy scripts also test with `[[` rather than `[` now; numbers read from outside are still read as decimal.
