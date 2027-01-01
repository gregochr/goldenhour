-- V261: says outright whether a row's sun-side low cloud is the four-model blend's, and keeps today's
-- far point (226 km) beside it (docs/engineering/low-cloud-blend-all-days-plan.md, step T2). Until now
-- "used" was worked out from a rescue and a changed cone figure; two and three days ahead the blend
-- replaces every slot's figures with no rescue, and the cone may be equal while the far point or the
-- trend differs. A row written before this migration reads null and is still worked out that way.
--
-- blend_used is written for every slot that has a blend record, false where nothing was replaced.
-- met_far_solar_low_cloud is today's figure before any swap. Neither is ever served or prompted.
--
-- All nullable. INTEGER, not SMALLINT: production runs ddl-auto: validate, and the entity maps Integer.
ALTER TABLE forecast_evaluation ADD COLUMN blend_used BOOLEAN;
ALTER TABLE forecast_evaluation ADD COLUMN met_far_solar_low_cloud INTEGER;
ALTER TABLE forecast_run_disposition ADD COLUMN blend_used BOOLEAN;
