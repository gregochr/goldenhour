### Refactor — LunarEclipseCatalog's long methods become named steps

The lunar eclipse record's validating constructor is split into named checks, and the seed builder takes one contacts value instead of nine arguments. Behaviour is unchanged; the code-metrics budget falls by 3 (232 to 229 on main as of this change).
