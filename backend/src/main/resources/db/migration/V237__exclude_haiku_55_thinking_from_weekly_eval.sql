-- V237: keep "Haiku 5.5 (thinking)" (HAIKU_55_T) out of the weekly Sky-Rating Eval.
--
-- The exclusion table (V213) is an opt-out list, so a new selectable model would otherwise join
-- the weekly run and cost money nobody asked for. An admin ticks it in Operations -> Scheduler
-- ("Weekly models"), which deletes this row. excluded_at is UTC, as the application writes it.
INSERT INTO sky_rating_eval_model_exclusion (model, excluded_at)
VALUES ('HAIKU_55_T', now() AT TIME ZONE 'UTC')
ON CONFLICT (model) DO NOTHING;
