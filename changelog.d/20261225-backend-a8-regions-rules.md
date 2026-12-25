### Changed — the region and rule methods are smaller

Batch A8 of the backend clean-up: seven long methods in `RegionService`, `NameNamespaceGuard`, `CoverageReasons`,
`AsOfEventResolver`, `CycleLocationOutcomeResolver`, `BluebellConditionService` and `BriefingEvaluationService` are
split into named private methods and small records. Nothing they do changes; tests were added first, on the old
code. The size budget falls from 60 to 50.
