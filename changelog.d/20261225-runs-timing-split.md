### Changed — the Runs timing view's code is split into smaller parts

No behaviour change. In Operations → Runs → Timing, the duration histogram, the "is it getting slower?" scatter, the
sunset planner, the ready-by card and the view around them are now built from smaller pieces, clearing their six
code-size findings. New tests pin the empty, one-run and no-suggestion states, and the order the charts are drawn in.
