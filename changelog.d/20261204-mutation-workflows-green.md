### Engineering — Mutation testing workflows repaired

The weekly PIT run failed in its "Plan shards" check because the new `service/ci` and `service/warnings` packages
sat under the default targets but in no shard; both now run in shard 5. The weekly Stryker run's own plan check failed
the same way for `quietDays.js` and `weekBest.js` (now in shards 7 and 10), so no shard ran on the last two weeks.
