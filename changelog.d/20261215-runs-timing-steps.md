### Refactor — RunsTimingService's long methods become named steps

`RunsTimingService.timing` is now a short sequence of named private steps (range and measure resolution, type medians, per-run sunsets, ready-by facts); behaviour is unchanged. The backend code-metrics budget falls by 3 (241 to 238 on main as of this change).
