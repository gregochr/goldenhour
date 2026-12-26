### Changed — the Sky Eval overview is built by four smaller classes (backend debt B7)

No behaviour change. `SkyRatingEvalOverviewService` keeps its name, constructor and `GET /overview` payload; what
it reads for a request moved to `SkyEvalHistory`, the per-model figures to `SkyEvalStats`, and the sessions and
per-fixture views to `SkyEvalRuns`, all package-private. Golden outcomes (the JSON, every collaborator call in
order and every log line), recorded on the old class, pass unchanged on the new one.
