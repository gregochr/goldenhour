### Changed — scheduled batch submission: disposition recording and buckets split out (C3, part 1)

No change in behaviour. Two package-private classes leave `ScheduledBatchEvaluationService`:
`SubmissionDispositions` (what happened to each place considered, and the weather pre-fetch calls)
and `ScheduledBuckets` (which buckets a cycle submits, their outcomes and their log lines). The
service keeps the running guards and every submission to Anthropic. New tests pin what is stored,
submitted and logged for every mix of failing buckets and every orphan position.
