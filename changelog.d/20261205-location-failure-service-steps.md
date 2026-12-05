### Refactor — location failure tracking's long methods get names

`LocationFailureService`'s sweep and evidence-applying methods are split into named steps, and its pure types (`LikeEvidence`, `FailureSweep`, `CountedFailure`) moved to package-private siblings. Behaviour, log lines, repository calls and the settle lock's extent are unchanged; the code-metrics budget falls by 6.
