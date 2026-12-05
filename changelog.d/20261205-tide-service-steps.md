### Refactor — TideService's long methods become named steps

The tide statistics calculation (`getTideStats`) is now a short chain of named steps in a package-private `TideStatsCalculator`, and the tide-state, midpoint and next/nearest-extreme rules live in a package-private `TideClassifier`; `TideService` keeps every public and package-private signature and delegates. Behaviour is unchanged; the code-metrics budget falls by 2 (294 to 292 on main as of this change).
