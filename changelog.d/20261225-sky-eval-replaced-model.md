### Changed — Sky Eval's "In use" also shows the models production replaced

When production switches model for a run type, the model it replaced is now recorded
(`model_selection.previous_model`, V241, with the 2026-12-23 switch backfilled) and served per lane as
`previousModel`. The Sky Eval chart's "In use" choice shows the models production runs now plus those they
replaced; thicker lines still mean what production runs now.
