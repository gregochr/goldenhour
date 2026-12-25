### Refactor — origin, reach and conflict helpers split (frontend debt N6)

`planConflicts`, `planOrigin`, `pickGeography` and `heatSpots` are cut into smaller functions, which clears five
size and complexity suppressions. No behaviour changes: every export keeps its name and shape, and new tests pin
the guard order, result shapes and identity.
