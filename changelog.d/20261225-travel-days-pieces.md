### Changed — Travel days calendar, list and range panel split into smaller pieces

A refactor with no change in behaviour. The calendar's header, grid and draft bar are components of their own, its
cursor and its drag-and-tap picking are hooks, and the range panel's Remove is a hook and a row. Six size and
complexity suppressions are gone, and new tests pin the drag, keyboard, focus and remove behaviour first.
