-- Star check export: one JSON object per stored two- or three-day sky request of one night, whose slot has a
-- complete blend (cone and far) recorded beside today's figure. READ-ONLY (one SELECT). Run with psql -At and
-- -v night=YYYY-MM-DD (the UTC date of the run), so each line is one object; see README.md. A plain SELECT, not
-- \copy: COPY's text format would escape the backslashes inside the JSON. Stored prompts are pruned after 30 days.
SELECT json_build_object(
           'evaluation_id', e.id,
           'location_id', e.location_id,
           'place', l.name,
           'target_date', e.target_date,
           'target_type', e.target_type,
           'days_ahead', e.days_ahead,
           'run_at', CAST(e.forecast_run_at AS VARCHAR(40)),
           'prompt_hash', e.prompt_hash,
           'today_cone', e.met_solar_low_cloud,
           'today_far', e.met_far_solar_low_cloud,
           'blend_cone', e.blend_solar_low_cloud,
           'blend_far', e.blend_far_solar_low_cloud,
           'trend_t3', e.blend_trend_t3_low_cloud,
           'trend_t2', e.blend_trend_t2_low_cloud,
           'trend_t1', e.blend_trend_t1_low_cloud,
           'upwind_now', e.blend_upwind_now_low_cloud,
           'upwind_event', e.blend_upwind_event_low_cloud,
           'rating', e.rating,
           'user_message', p.user_message)::text
FROM forecast_evaluation e
JOIN locations l ON l.id = e.location_id
JOIN forecast_evaluation_prompt p ON p.evaluation_id = e.id
WHERE CAST(e.forecast_run_at AS date) = CAST(:'night' AS date)
  AND e.days_ahead IN (2, 3)
  AND e.target_type IN ('SUNRISE', 'SUNSET')
  AND e.blend_used IS FALSE
  AND e.met_solar_low_cloud IS NOT NULL
  AND e.blend_solar_low_cloud IS NOT NULL
  AND e.blend_far_solar_low_cloud IS NOT NULL
  -- a woodland-only place has no sky rating (LocationEntity.isWoodlandOnly)
  AND NOT (EXISTS (SELECT 1 FROM location_location_type t
                   WHERE t.location_id = l.id AND t.location_type = 'WOODLAND')
           AND NOT EXISTS (SELECT 1 FROM location_location_type t
                           WHERE t.location_id = l.id
                             AND t.location_type IN ('LANDSCAPE', 'SEASCAPE', 'WATERFALL')))
ORDER BY e.id;
