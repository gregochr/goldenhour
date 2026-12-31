-- Claude's own sky rating when the weak-scores cap (docs/engineering/weak-scores-cap-plan.md) cut it to 3;
-- null on every other row. Without it a capped 3 cannot be told from a real one, and the cap could not be
-- measured. Never served.
ALTER TABLE forecast_evaluation ADD COLUMN sky_rating_uncapped INTEGER;
