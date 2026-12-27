-- V238: keep Sonnet 5.6 (SONNET_56) out of the weekly Sky-Rating Eval until an admin ticks it.
--
-- The exclusion table (V213) is an opt-out list, so a new selectable model would otherwise join
-- the weekly run and cost money nobody asked for. An admin ticks it in Operations -> Scheduler ("Weekly models"),
-- which deletes this row. excluded_at is UTC, as the application writes it.
INSERT INTO sky_rating_eval_model_exclusion (model, excluded_at)
VALUES ('SONNET_56', now() AT TIME ZONE 'UTC')
ON CONFLICT (model) DO NOTHING;
