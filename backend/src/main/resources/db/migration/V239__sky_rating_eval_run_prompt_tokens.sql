-- V239: Sky Eval runs record the prompt tokens and the number of billed attempts (model-registry-plan.md, Phase 4).
--
-- prompt_tokens is input plus cache writes plus cache reads over the attempts that returned usage;
-- billed_attempts counts those attempts. The monthly cost projection divides one by the other, so an attempt
-- with no reply never dilutes an average. Both are NULL on every earlier row and are never read as zero.
ALTER TABLE sky_rating_eval_run ADD COLUMN prompt_tokens BIGINT;
ALTER TABLE sky_rating_eval_run ADD COLUMN billed_attempts INTEGER;
