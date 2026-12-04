### Refactor — ForecastTaskCollector's scheduled pass moves into its own classes

The scheduled collection pass that lived as an inner class of `ForecastTaskCollector` is now
`ScheduledBatchPass`, with its lane decision (`CandidateLane`), task builders
(`ScheduledTaskFactory`), live-ratings view (`LiveRatings`), tallies (`TriageCounters`,
`EligibilityAggregator`) and small carriers (`PassContext`, `Admission`, `ScheduledPassDeps`) each in
their own package-private file, and the tide-snapshot, inversion-profile and triage helpers both
collection paths share are `BatchTriageSupport`. No behaviour change: every log line keeps the
collector's logger name, the collector's public API and collaborator instances are unchanged, and the
existing tests pass untouched. `ForecastTaskCollector` drops from 1,420 to 596 lines; its `FileLength` and `ClassFanOutComplexity` rows
(now 44, down from a higher count) stay in the Checkstyle metrics budget until the region-filtered path
moves in the next PR, and no new row is added (sum 418 before and after).
