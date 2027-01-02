-- V260: the rest of what the four-model low-cloud blend said about a slot: its trend hours before the
-- event and its upwind point (docs/engineering/low-cloud-blend-all-days-plan.md, step T1). The event
-- hour of the trend is blend_solar_low_cloud (V258), so it is not stored twice. Nothing reads these
-- columns back and nothing serves them; they are written only while a
-- photocast.low-cloud-blend setting records the slot's day (mode: today and tomorrow; further-mode:
-- two and three days ahead).
--
-- All nullable: a row written before this migration, with the setting off, for a wood, or with no
-- blend reads null. The upwind pair is also null where there is no blended upwind sample.
--
-- INTEGER, not SMALLINT: production runs ddl-auto: validate, and the entity maps Integer.
ALTER TABLE forecast_evaluation ADD COLUMN blend_trend_t3_low_cloud INTEGER;
ALTER TABLE forecast_evaluation ADD COLUMN blend_trend_t2_low_cloud INTEGER;
ALTER TABLE forecast_evaluation ADD COLUMN blend_trend_t1_low_cloud INTEGER;
ALTER TABLE forecast_evaluation ADD COLUMN blend_upwind_now_low_cloud INTEGER;
ALTER TABLE forecast_evaluation ADD COLUMN blend_upwind_event_low_cloud INTEGER;
