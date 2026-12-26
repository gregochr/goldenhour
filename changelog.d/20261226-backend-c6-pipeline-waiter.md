### Changed — the forecast cycle's orchestrator is split into four named parts

No behaviour change. `PipelineOrchestrator` keeps the order of a run. The wait for batches is now
`CycleBatchWaiter`; deciding whether an aborted or failed cycle is tried again, with the RETRY_FAILED phase, is
`CycleRetry`; recording a finished run, alerting and handing on the after-run work is `CycleFinisher`. New tests
pin these paths by a journal of collaborator calls and log lines (the wait's tests record clock reads too).
