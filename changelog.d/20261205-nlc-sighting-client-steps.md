### Refactor — NlcSightingClient's long methods become named steps

The noctilucent-cloud scraper's `refresh` and its live-table row parse are now short methods calling named steps: `usesMonthPlaceholders`, `skipOutsideSeason`, `answered404Today`, `retained` and `scrape` for the refresh, and `hasRequiredCells`, `tableInstant` and `fullLocation` for the table row. Nothing visible changes. The Checkstyle code-metrics budget falls by 3 (294 to 291 on main as of this change): the cyclomatic and NPath findings on that file are gone.
