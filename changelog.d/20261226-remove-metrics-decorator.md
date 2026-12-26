### Removed — the unused metrics decorator

`MetricsLoggingDecorator` was only built when the old evaluation service was handed a job run, and its one
caller passed none, so it never ran. It is gone, with the job run parameter, the service's `JobRunService`
dependency and the cache-diagnostics field of `EvaluationDetail` that only the decorator read. No behaviour
change: the live Sky Eval path makes the same call, and the `api_call_log` writes of the batch, Ask,
briefing and aurora paths are untouched.
