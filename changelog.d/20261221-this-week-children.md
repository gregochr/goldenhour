### Refactor — three parts of This week become their own components

The This week bar, the hazard notice and the pane's status line move out of `WindowFirstShell` into `components/shell/` (`ThisWeekBar`, `PlanSafetyNote`, `PaneStatus`) with no visible change; the shell sheds 82 counted lines (1,499 to 1,417).
