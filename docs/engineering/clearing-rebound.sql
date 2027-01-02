-- How often [CLEARING] is printed while low cloud is coming back. Follows weak-scores-cap-plan.md §9. Read-only apart from session temp tables.
\echo '=== 0. Coverage'
CREATE TEMP TABLE t AS
WITH newest AS (
  SELECT DISTINCT ON (e.location_id, e.target_date, e.target_type) e.*
  FROM forecast_evaluation e
  WHERE e.target_date BETWEEN CURRENT_DATE - 30 AND CURRENT_DATE - 1
    AND e.target_type IN ('SUNRISE', 'SUNSET')
    AND (e.rating IS NOT NULL OR e.triage_reason IS NOT NULL)
    AND e.scored_at <= e.solar_event_time AT TIME ZONE 'UTC'
  ORDER BY e.location_id, e.target_date, e.target_type, e.forecast_run_at DESC, e.id DESC),
msg AS (
  SELECT n.id, n.location_id, n.target_date, n.target_type, n.evaluation_model AS model, n.sky_rating,
         n.fiery_sky_potential AS fiery, n.golden_hour_potential AS golden,
         substring(p.user_message FROM 'Solar horizon cloud trend[^\n]*') AS line
  FROM newest n JOIN forecast_evaluation_prompt p ON p.evaluation_id = n.id
  WHERE n.sky_rating IS NOT NULL),
lows AS (
  SELECT m.*, ARRAY(SELECT x[1]::int FROM regexp_matches(m.line, '=low(\d+)%', 'g') WITH ORDINALITY r(x, i) ORDER BY i) AS low
  FROM msg m WHERE m.line IS NOT NULL)
SELECT l.*, low[cardinality(low)] AS event_low,
       low[cardinality(low)] - (SELECT min(v) FROM unnest(low) v) AS rebound,
       line LIKE '%[CLEARING%' AS clearing, line LIKE '%[BUILDING%' AS building
FROM lows l WHERE cardinality(low) >= 3;

SELECT model, count(*) AS slots, count(*) FILTER (WHERE clearing) AS clearing, count(*) FILTER (WHERE building) AS building,
       min(target_date) AS first_date, max(target_date) AS last_date
FROM t GROUP BY model ORDER BY model;

CREATE TEMP TABLE g AS
SELECT t.*, CASE WHEN clearing AND rebound >= 20 THEN 'c. clearing, back 20+'
                 WHEN clearing AND rebound >= 10 THEN 'b. clearing, back 10-19'
                 WHEN clearing THEN 'a. clearing, holds' ELSE 'd. no label' END AS grp,
       CASE WHEN event_low < 20 THEN '0-19' WHEN event_low < 40 THEN '20-39' ELSE '40+' END AS event_band
FROM t WHERE NOT building;

\echo '=== 1. How often a clearing label hides cloud coming back'
SELECT model, grp, count(*) AS slots, count(DISTINCT target_date) AS dates,
       round(100.0 * avg((sky_rating >= 4)::int), 1) AS pct_worth_it
FROM g WHERE clearing GROUP BY 1, 2 ORDER BY 1, 2;

\echo '=== 2. Stars and scores, at the same forecast low cloud'
SELECT model, event_band, grp, count(*) AS slots, count(DISTINCT target_date) AS dates,
       round(avg(sky_rating), 2) AS star, round(avg(fiery)) AS fiery, round(avg(golden)) AS golden,
       round(100.0 * avg((sky_rating >= 4)::int), 1) AS pct_worth_it
FROM g GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;

\echo '=== 3. Observed low cloud against forecast, each date counted once'
WITH d AS (
  SELECT g.event_band, g.grp, g.target_date, count(*) AS slots, avg(g.event_low) AS fc, avg(v.horizon_low_cloud) AS seen
  FROM g JOIN cloud_verification v ON v.forecast_evaluation_id = g.id
  WHERE v.horizon_low_cloud IS NOT NULL GROUP BY 1, 2, 3)
SELECT event_band, grp, sum(slots) AS slots, count(*) AS dates, round(avg(fc)) AS forecast_low, round(avg(seen)) AS observed_low,
       round(avg(seen - fc), 1) AS observed_minus_forecast, round(stddev(seen - fc), 1) AS spread
FROM d GROUP BY 1, 2 ORDER BY 1, 2;

\echo '=== 4. How was it?'
SELECT g.grp, count(*) AS ratings, count(DISTINCT g.target_date) AS dates, round(avg(g.sky_rating), 2) AS forecast_star,
       round(avg(o.rating), 2) AS seen
FROM g JOIN outcome_rating o ON o.location_id = g.location_id AND o.event_date = g.target_date AND o.event_type = g.target_type
WHERE o.rating IS NOT NULL GROUP BY 1 ORDER BY 1;

\echo '=== 5. Examples: low cloud from three hours before to the event'
SELECT l.name, x.target_date, x.target_type, x.low, x.sky_rating, x.fiery, x.golden, v.horizon_low_cloud AS observed
FROM (SELECT g.*, row_number() OVER (PARTITION BY target_date ORDER BY rebound DESC, id) AS n FROM g WHERE clearing AND rebound >= 10) x
JOIN locations l ON l.id = x.location_id LEFT JOIN cloud_verification v ON v.forecast_evaluation_id = x.id
ORDER BY x.n, x.rebound DESC LIMIT 15;
