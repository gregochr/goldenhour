### Refactor — BriefingCandidateCollector's long methods become named steps

`BriefingCandidateCollector.collectForecastCandidates` is split into named private steps (per day, per region, per slot, and the whole-day skips), with no change to what it collects, skips or logs. The metrics budget falls by 3 (238 to 235 on main as of this change).
