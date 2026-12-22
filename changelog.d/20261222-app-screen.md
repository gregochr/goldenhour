### Refactor — `AppInner` under every size limit: `AppScreen`, `AppMain`, `AppOverlays`

Step A10 of the shell and App split. What stands under the Plan's error boundary moved to
`components/app/AppScreen.jsx` and `AppMain.jsx`, and the settings dialog and two sign-in prompts to
`AppOverlays.jsx`. `AppInner` keeps every hook, in the same order, and `App.jsx` has no suppression rows left.
One behaviour differs: the shell's prop expressions and the two pane builders are now evaluated below the
boundary, so a throw in one shows its fallback where it blanked the page before.
