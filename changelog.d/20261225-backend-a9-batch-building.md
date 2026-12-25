### Internal — the batch-building methods are shorter (backend debt A9)

`BatchSubmissionService`, `ForceEvalHeadlineSelector`, `ForceSubmitBatchService`,
`SupersedingDispositionService` and `AuroraResultHandler` moved steps into named private methods.
No behaviour change; eight code-metrics findings cleared (budget 208 to 200).
