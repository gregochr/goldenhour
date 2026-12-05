### Refactor — the sub-region picks service's long methods get names

The sub-region picks service's change-rule dates, standing, request-shape checks and option and suggestion views moved into a package-private `SubRegionRules`, and `authorise`, `validate` and `buildState` were split into named steps. Behaviour is unchanged (every repository call, log line and error message keeps its order and text), and the code-metrics budget falls by 7 (395 to 388).
