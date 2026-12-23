### Refactor — the shell's four dialogs move into their own components (W12)

The spot list, Find, the area sheet and the four-day location sheet are now rendered by `ShellSpotList`, `ShellFind`,
`ShellAreaSheet` and `ShellLocationSheet` in `components/shell/`. No behaviour change.
