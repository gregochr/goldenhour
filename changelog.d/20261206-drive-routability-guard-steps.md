### Refactor — DriveRoutabilityGuard's long methods become named steps

The routability guard's update check and ORS answer reading are split into named private steps (the code-metrics budget falls from 278 to 275 on main as of this change). Behaviour is unchanged.
