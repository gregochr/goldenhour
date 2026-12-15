### Refactor — DriveTimeRefreshJob's long methods become named steps

`DriveTimeRefreshJob.run` is split into named steps (eligible users, one user's refresh, omitted-location collection and the run summary) with no change in behaviour, taking the backend code-metrics budget down by 2 (214 to 212 on main as of this change).
