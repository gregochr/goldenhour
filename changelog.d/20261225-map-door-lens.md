### Refactor — the plan door's filter lens has its own hook

`MapView`'s record of what a door switched on, its appliers and clears, its lifetime effect and the words of the
Filters popover's door row moved to `hooks/useDoorLens.js` (`docs/engineering/mapview-split-plan.md`, M21 part 2).
No change to what a reader sees or does.
