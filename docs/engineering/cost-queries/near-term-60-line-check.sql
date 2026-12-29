-- Read-only, PRODUCTION. Should today's and tomorrow's cloud line go back from 60% to 80%?
-- (near-term-cloud-line-plan.md, Phase 0). No Claude spend. Run with:
--   docker exec -i goldenhour-db psql -U goldenhour -d goldenhour < docs/engineering/cost-queries/near-term-60-line-check.sql
-- "Blanket" = sun-side low cloud 61-80% and not a thin strip (far reading missing, or less than 30 points lower).

\echo '1. What would readers see? Stars given to blanket 61-80% skies at T+2/T+3 that carried the BLOCKED label'
SELECT f.evaluation_model                                              AS model,
       count(*)                                                        AS rated,
       count(*) FILTER (WHERE COALESCE(f.sky_rating, f.rating) = 1)    AS n_1,
       count(*) FILTER (WHERE COALESCE(f.sky_rating, f.rating) = 2)    AS n_2,
       count(*) FILTER (WHERE COALESCE(f.sky_rating, f.rating) = 3)    AS n_3,
       count(*) FILTER (WHERE COALESCE(f.sky_rating, f.rating) >= 4)   AS n_ge_4
FROM forecast_evaluation f
JOIN forecast_evaluation_prompt p ON p.evaluation_id = f.id
WHERE f.target_type IN ('SUNRISE', 'SUNSET')
  AND f.days_ahead IN (2, 3)
  AND COALESCE(f.sky_rating, f.rating) IS NOT NULL
  AND f.solar_low_cloud BETWEEN 61 AND 80
  AND (f.far_solar_low_cloud IS NULL OR f.solar_low_cloud - f.far_solar_low_cloud < 30)
  AND position('[BLOCKED' IN p.user_message) > 0
GROUP BY 1
ORDER BY 1;

\echo '2. Was the cloud there? Last T+0/T+1 look per slot since 16 Nov, against reanalysed low cloud at the horizon'
WITH last_look AS (
    SELECT DISTINCT ON (f.location_id, f.target_date, f.target_type)
           f.id, f.target_date, f.triage_reason, f.solar_low_cloud, f.far_solar_low_cloud,
           COALESCE(f.sky_rating, f.rating) AS stars
    FROM forecast_evaluation f
    WHERE f.target_type IN ('SUNRISE', 'SUNSET')
      AND f.days_ahead IN (0, 1)
      AND f.forecast_run_at >= TIMESTAMP '2026-11-16'
      AND f.forecast_run_at < f.solar_event_time
      AND NOT EXISTS (SELECT 1 FROM location_location_type t WHERE t.location_id = f.location_id
                        AND t.location_type IN ('WOODLAND', 'BLUEBELL', 'WILDLIFE'))
      AND f.solar_low_cloud IS NOT NULL
      AND (COALESCE(f.sky_rating, f.rating) IS NOT NULL OR f.triage_reason IS NOT NULL)
    ORDER BY f.location_id, f.target_date, f.target_type, f.forecast_run_at DESC, f.id DESC
),
banded AS (
    SELECT l.*, v.horizon_low_cloud AS observed,
           CASE WHEN l.solar_low_cloud BETWEEN 41 AND 60 AND l.triage_reason IS NULL
                    THEN 'a. 41-60, rated'
                WHEN l.triage_reason IS DISTINCT FROM 'HIGH_CLOUD'
                     OR l.solar_low_cloud - l.far_solar_low_cloud >= 30 THEN NULL
                WHEN l.solar_low_cloud BETWEEN 61 AND 80 THEN 'b. 61-80 blanket, stood down'
                WHEN l.solar_low_cloud > 80 THEN 'c. over 80 blanket, stood down' END AS band
    FROM last_look l
    JOIN cloud_verification v ON v.forecast_evaluation_id = l.id
    WHERE v.horizon_low_cloud IS NOT NULL
)
SELECT band,
       count(*)                                                                   AS slots,
       count(DISTINCT target_date)                                                AS dates,
       round(avg(solar_low_cloud))                                                AS mean_forecast,
       round(avg(observed))                                                       AS mean_observed,
       round(100.0 * count(*) FILTER (WHERE observed <= 60) / count(*), 1)        AS pct_not_blocked,
       round(100.0 * count(*) FILTER (WHERE observed < 40) / count(*), 1)         AS pct_open
FROM banded
WHERE band IS NOT NULL
GROUP BY band
ORDER BY band;

\echo '3. What did people see? Outcome ratings on slots whose last look was a 61-80% cloud stand-down'
WITH last_look AS (
    SELECT DISTINCT ON (f.location_id, f.target_date, f.target_type)
           f.location_id, f.target_date, f.target_type, f.triage_reason, f.solar_low_cloud
    FROM forecast_evaluation f
    WHERE f.target_type IN ('SUNRISE', 'SUNSET')
      AND f.days_ahead IN (0, 1)
      AND f.forecast_run_at >= TIMESTAMP '2026-11-16'
      AND f.forecast_run_at < f.solar_event_time
      AND NOT EXISTS (SELECT 1 FROM location_location_type t WHERE t.location_id = f.location_id
                        AND t.location_type IN ('WOODLAND', 'BLUEBELL', 'WILDLIFE'))
      AND (COALESCE(f.sky_rating, f.rating) IS NOT NULL OR f.triage_reason IS NOT NULL)
    ORDER BY f.location_id, f.target_date, f.target_type, f.forecast_run_at DESC, f.id DESC
)
SELECT o.rating AS seen_stars, count(*) AS ratings, count(DISTINCT o.event_date) AS dates
FROM last_look l
JOIN outcome_rating o ON o.location_id = l.location_id
                     AND o.event_date = l.target_date
                     AND o.event_type = l.target_type
WHERE l.triage_reason = 'HIGH_CLOUD'
  AND l.solar_low_cloud BETWEEN 61 AND 80
  AND o.rating IS NOT NULL
GROUP BY 1
ORDER BY 1;
