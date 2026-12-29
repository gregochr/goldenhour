-- Astro conditions now run at the end of the afternoon forecast cycle and reuse its weather
-- (open-meteo-savings-plan S2, design A). The scheduled job becomes the fallback, which must fire AFTER the
-- cycle all year: the cycle is sun-relative, so a fixed 15:30 UTC would fire before it in summer.
--
-- Sunset minus 60 minutes at the scheduler's reference point. The cron is the solar trigger's fallback,
-- 19:30 UTC, after a midsummer cycle. The row moves only if it still holds V170's seeded schedule, so an
-- owner's edit stays; the status (ACTIVE or PAUSED) is never touched.
UPDATE scheduler_job_config
   SET schedule_type = 'SOLAR_OFFSET',
       solar_event = 'SUNSET',
       solar_offset_minutes = 60,
       cron_expression = '0 30 19 * * *',
       updated_at = CURRENT_TIMESTAMP
 WHERE job_key = 'astro_conditions_refresh'
   AND schedule_type = 'CRON'
   AND cron_expression = '0 30 15 * * *'
   AND time_zone IS NULL;

UPDATE scheduler_job_config
   SET description = 'Fallback for tonight''s and tomorrow night''s astro observing conditions (cloud, '
           || 'visibility, moonlight) for every enabled location with a Bortle class. The afternoon forecast '
           || 'cycle normally scores them from its own weather; this run fetches and scores only when it did '
           || 'not. Run now always fetches fresh. No Claude call.'
 WHERE job_key = 'astro_conditions_refresh';
