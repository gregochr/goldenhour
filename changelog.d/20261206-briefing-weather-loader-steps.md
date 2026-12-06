### Refactor — BriefingWeatherLoader's long methods become named steps

The per-location weather fetch is split into named steps (group by grid cell, plan which cells the cycle already has, fetch the missing cells, build the failed-batch result, fan out and capture grid coordinates). Behaviour is unchanged, and the code-metrics budget falls by three (278 to 275 on main as of this change).
