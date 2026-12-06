### Refactor — ReachVerdictService's long methods become named steps

The per-window body shaping moved out of `ReachVerdictService` into a plain package-private helper, split into named steps, with no change to what the reach endpoint returns. This lowers the backend code-metrics budget by 3 (254 to 251 on main as of this change).
