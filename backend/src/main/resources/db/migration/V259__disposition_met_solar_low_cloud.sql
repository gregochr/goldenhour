-- V259: today's solar-horizon low cloud on the disposition row
-- (docs/engineering/low-cloud-blend-rescue-plan.md §3). In "rescue" mode solar_low_cloud holds the
-- blend for a rescued candidate, so this is where today's number survives. Written in "record" and
-- "rescue"; never served. Nullable: rows written before this migration or with the mode off read null.
--
-- INTEGER, not SMALLINT: production runs ddl-auto: validate, and the entity maps Integer.
ALTER TABLE forecast_run_disposition ADD COLUMN met_solar_low_cloud INTEGER;
