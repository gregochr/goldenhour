-- V240: a forecast batch remembers which models it asked for (far-term-haiku-55-thinking-plan.md, Phase 1).
--
-- HAIKU_55 and HAIKU_55_T share the API model id, so a result alone cannot say which was requested. The value is
-- the distinct EvaluationModel names in the batch, comma-separated, set when the row is created. NULL on every
-- earlier row and on batches that do not record it (aurora), where the model is resolved from the id as before.
ALTER TABLE forecast_batch ADD COLUMN request_models VARCHAR(100);
