### Refactor — NamedAreaLookup's long methods become named steps

`NamedAreaLookup.namedAreaResult` is split into named private steps (window walk, region read, member filter, sort, notes); its output is unchanged. The code-metrics budget falls by 3 (244 to 241 on main as of this change).
