-- Far-Term replay export: one JSON object per stored Haiku T+2/T+3 sky prompt. READ-ONLY (one SELECT).
-- Run with psql -At so each line is one object; see README.md. Stored prompts are pruned after 30 days.
SELECT json_build_object(
           'evaluation_id', e.id,
           'location_id', e.location_id,
           'lat', l.lat,
           'lon', l.lon,
           'grid_lat', l.grid_lat,
           'grid_lng', l.grid_lng,
           'target_date', e.target_date,
           'target_type', e.target_type,
           'run_hour', SUBSTR(CAST(e.forecast_run_at AS VARCHAR(40)), 1, 13),
           'days_ahead', e.days_ahead,
           'solar_low_cloud', e.solar_low_cloud,
           'solar_mid_cloud', e.solar_mid_cloud,
           'solar_high_cloud', e.solar_high_cloud,
           'stored_sky_rating', e.sky_rating,
           'coastal', e.prompt_hash = '0368012b08105592d0ca49cf3b4faa361945890845e7cab2f1cb4cc467b417f1',
           'user_message', p.user_message)::text
FROM forecast_evaluation e
JOIN locations l ON l.id = e.location_id
JOIN forecast_evaluation_prompt p ON p.evaluation_id = e.id
WHERE l.grid_lat IS NOT NULL
  AND e.rating IS NOT NULL
  AND e.target_type IN ('SUNRISE', 'SUNSET')
  AND e.days_ahead IN (2, 3)
  AND e.evaluation_model = 'HAIKU'
  AND e.prompt_hash IN ('90f822a7deebebc07703bf835083b6cf5d641209908550610d00386a8f58967a',
                        '0368012b08105592d0ca49cf3b4faa361945890845e7cab2f1cb4cc467b417f1')
  AND NOT EXISTS (SELECT 1 FROM location_location_type t
                  WHERE t.location_id = l.id AND t.location_type IN ('WOODLAND', 'BLUEBELL', 'WILDLIFE'))
ORDER BY e.id;
