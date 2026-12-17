-- V236: the low-cloud readings triage used, kept on the disposition row.
--
-- A skipped slot's fresh readings were thrown away: triage read them and stored nothing, so whether a
-- place stood down at 59% or 40% low cloud at the solar horizon could not be reconstructed afterwards
-- (docs/engineering/skipped-slot-drift-plan.md, part B). These three columns keep them.
--
-- INTEGER, not SMALLINT: production runs ddl-auto: validate, and the entity maps Integer.
-- All three are nullable: a row written before this migration, a candidate triage never ran for, and
-- a place with no directional-cloud sample read null.
ALTER TABLE forecast_run_disposition ADD COLUMN solar_low_cloud INTEGER;
ALTER TABLE forecast_run_disposition ADD COLUMN far_solar_low_cloud INTEGER;
ALTER TABLE forecast_run_disposition ADD COLUMN low_cloud INTEGER;
