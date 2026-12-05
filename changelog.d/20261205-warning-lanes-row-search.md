### Refactor — the warning lanes place each run without a dead search

`buildWarningLanes` placed each warning run by searching for a free row at or below the lowest overlapping row, but no row there can overlap, so the search always took that first row. It now takes it directly. The lanes are unchanged; a generated-layout test pins the invariants.
