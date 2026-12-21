### Refactor — the Further ahead feed's state moves out of WindowFirstShell into its own hooks

The almanac feed, its NEW badge, the "watching" count and the two mark-seen writes now live in `useFurtherAheadFeed`, and the pending focus request, the way back to This week and the opened quiet days in `useFurtherAheadShellState`; nothing a reader sees or does changes. The shell sheds 59 counted lines (1,558 to 1,499), with no suppression row changed.
