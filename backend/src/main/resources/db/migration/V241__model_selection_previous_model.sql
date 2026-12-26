-- The model each run type was set to before its latest change, shown by the Sky Eval chart's "In use" choice.
-- Null means not known (never changed since this column was added, or changed earlier and not backfilled).
ALTER TABLE model_selection ADD COLUMN previous_model VARCHAR(10);

-- Backfill the 2026-12-23 switch of both batch types to HAIKU_55_T. Evidence (production, read-only,
-- 2026-12-25): model_selection shows both rows updated 2026-12-23 15:58; api_call_log batch calls 0-1 days
-- ahead were SONNET_55 up to 2026-12-23 13:20 and HAIKU_55_T from 21:12, and calls 2-3 days ahead were HAIKU
-- up to 2026-12-23 05:08 and then HAIKU_55_T. The guards leave a row switched since then as null rather than
-- giving it a wrong value.
UPDATE model_selection SET previous_model = 'SONNET_55'
 WHERE run_type = 'BATCH_NEAR_TERM' AND active_model = 'HAIKU_55_T' AND previous_model IS NULL
   AND updated_at >= '2026-12-23' AND updated_at < '2026-12-24';

UPDATE model_selection SET previous_model = 'HAIKU'
 WHERE run_type = 'BATCH_FAR_TERM' AND active_model = 'HAIKU_55_T' AND previous_model IS NULL
   AND updated_at >= '2026-12-23' AND updated_at < '2026-12-24';
