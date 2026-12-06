### Refactor — BriefingHeadlineGenerator's long methods become named steps

The Daily Briefing headline is now assembled from small named steps (collecting the GO events, the past-today skip, picking the best one, wording the GO headline and the marginal fallback), with the wording, the choice of day and event, and the two clock reads unchanged. The code-metrics budget falls by 2 (251 to 249 on main as of this change).
