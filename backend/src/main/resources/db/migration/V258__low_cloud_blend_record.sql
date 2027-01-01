-- V258: what the four-model low-cloud blend said about a slot, recorded beside today's figure
-- (docs/engineering/low-cloud-blend-rescue-plan.md). Nothing reads these columns back and nothing
-- serves them; they are written only while photocast.low-cloud-blend.mode is "record".
--
-- All nullable: a row written before this migration, with the mode off, or for a wood reads null.
-- met_solar_low_cloud is set with the blend columns null when the mode is "record" and there was no
-- blend, so places left out can be counted.
--
-- INTEGER, not SMALLINT: production runs ddl-auto: validate, and the entities map Integer.
ALTER TABLE forecast_evaluation ADD COLUMN met_solar_low_cloud INTEGER;
ALTER TABLE forecast_evaluation ADD COLUMN blend_solar_low_cloud INTEGER;
ALTER TABLE forecast_evaluation ADD COLUMN blend_far_solar_low_cloud INTEGER;
ALTER TABLE forecast_evaluation ADD COLUMN blend_rescue BOOLEAN;

ALTER TABLE forecast_run_disposition ADD COLUMN blend_solar_low_cloud INTEGER;
ALTER TABLE forecast_run_disposition ADD COLUMN blend_rescue BOOLEAN;
