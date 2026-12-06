### Refactor — WindowComingUpEntry.jsx's long component becomes named parts and steps

The Coming up entry's class list, DOM ids, day-chip names, door kind and map hand-offs moved into a React-free `windowComingUpEntryModel.js`, and the long `DayChips` and `WindowComingUpEntry` components split into small named parts in `WindowComingUpEntryParts.jsx` (one day chip, the row, the tags, the facts block, the coincidence lines, the door). No visible change, and the ESLint suppression baseline falls by four (360 to 356 on main as of this change).
