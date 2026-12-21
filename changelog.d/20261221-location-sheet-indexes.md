### Refactor — the location sheet's indexes move out of the shell into one hook

The eight memos behind the location sheet (the type map, gloss, roster record, slot, tide, eclipse and score indexes, and the "plan from here" offer) now live in `useLocationSheetIndexes`, with no visible change. The shell file sheds 25 counted lines (1,417 to 1,392); the suppression sum is unchanged (325 on main as of this change).
