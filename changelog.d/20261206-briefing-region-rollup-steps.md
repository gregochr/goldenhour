### Refactor — BriefingRegionEvaluationRollup's long method becomes named steps

The per-region rollup is split into named steps (rating statistics, the zero-coverage line, the batch-triage names, and the display verdict and confidence in a small package-private class). Behaviour is unchanged, and the code-metrics budget falls by three (272 to 269 on main as of this change).
