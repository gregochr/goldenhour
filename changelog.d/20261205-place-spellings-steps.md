### Refactor — PlaceSpellings's long methods become named steps

The spelling helpers behind `look_up_place` (where a set of words matches, and the spellings near a reader's)
are split into small private steps with the same results. The code-metrics budget falls by 4 (305 to 301 on main
as of this change).
