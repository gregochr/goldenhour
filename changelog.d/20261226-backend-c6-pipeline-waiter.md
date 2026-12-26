### Changed — the forecast cycle's wait for its batches has its own class

No behaviour change. The poll of `forecast_batch`, the cycle's single time budget and the "how far is the set"
answer moved from `PipelineOrchestrator` into the package-private `CycleBatchWaiter`. Phases, run status, the
retry and the briefing stay in the orchestrator. New tests pin the wait by a journal of every clock read,
repository call, run write and log line.
