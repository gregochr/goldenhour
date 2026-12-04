### Engineering — ScheduledBatchEvaluationService: submitBuckets loops over the bucket list

`submitBuckets` had six near-identical submit blocks; they are now one loop over `buildNonEmptyBuckets`, with a `skyPrompt` flag on each bucket deciding whether the primer-warmed prefixes are passed. `applySubmissionFailures` and `doSubmitAuroraBatch` are split into named steps and `persistOnOrphan` takes the tasks record. Behaviour, log text and the batch API calls are unchanged; the code-metrics budget drops by 8 rows (515 to 507).
