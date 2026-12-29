-- Read-only, PRODUCTION. Would a small morning refresh of TODAY'S SUNSET give a better forecast?
-- Paste into: docker exec -i goldenhour-db psql -U goldenhour -d goldenhour <<'SQL' ... SQL
--
-- Today's sunset is rated by the overnight run and again by the afternoon run. The wait between them is about 8 hours
-- in midwinter and about 18 in midsummer. The proposal is one more look at about 07:30 UTC.
--
-- "Truth" is cloud_verification (Open-Meteo's archive), written some days after the event for the same points. Every
-- look at one sunset is scored against the same truth, so the looks compare fairly. The archive is itself a model, so
-- read the DIFFERENCE between two looks, never one look's error on its own. Neighbouring places share one sky: judge by
-- the number of days, not of sunsets.
--
-- Decision rule, set before the first run. Build it only if, for waits of 8 hours or more:
--   (a) table 1: the stars moved by 2 or more on at least 10% of sunsets; and
--   (b) table 1: later_closer_pct_days is at least 60; and
--   (c) table 2: horizon_extra at the overnight lead is at least 3 points above horizon_extra at the morning lead
--       (October to March: 9-12 h against 6-9 h; April to September: 18-24 h against 12-15 h).
-- Fewer than 20 checked days behind any figure used above is too few to decide on.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';

-- 1. By month: the first and last look made on the day of the sunset, at least 3 hours apart.
--    A look the weather ruled out counts as 1 star (the app shows it as Poor). Stars are Claude's sky stars, before tide,
--    where recorded, and are compared only when both looks used the same model.
--    *_err = average gap, in points of cloud, between forecast and truth. horizon = low cloud towards the sun, which
--    decides whether the light gets through; canvas = the larger of mid and high cloud overhead.
WITH looks AS (
    SELECT f.location_id, f.target_date, f.forecast_run_at AS run_at, f.solar_event_time AS event_at,
           f.evaluation_model AS model, f.triage_reason,
           CASE WHEN f.triage_reason IS NOT NULL THEN 1 ELSE COALESCE(f.sky_rating, f.rating) END AS stars,
           abs(f.solar_low_cloud - v.horizon_low_cloud)                                           AS horizon_err,
           abs(GREATEST(f.mid_cloud, f.high_cloud)
               - GREATEST(v.observer_mid_cloud, v.observer_high_cloud))                           AS canvas_err
    FROM forecast_evaluation f
    LEFT JOIN cloud_verification v ON v.forecast_evaluation_id = f.id
    WHERE f.target_type = 'SUNSET' AND f.days_ahead = 0
      AND f.forecast_run_at < f.solar_event_time AND f.solar_low_cloud IS NOT NULL
),
first_look AS (
    SELECT DISTINCT ON (location_id, target_date) * FROM looks ORDER BY location_id, target_date, run_at
),
last_look AS (
    SELECT DISTINCT ON (location_id, target_date) * FROM looks ORDER BY location_id, target_date, run_at DESC
),
pairs AS (
    SELECT a.target_date, extract(epoch FROM a.event_at - a.run_at) / 3600 AS first_lead,
           extract(epoch FROM b.event_at - b.run_at) / 3600                AS last_lead,
           extract(epoch FROM b.run_at - a.run_at) / 3600                  AS wait,
           CASE WHEN a.model = b.model OR a.triage_reason IS NOT NULL OR b.triage_reason IS NOT NULL
                THEN b.stars - a.stars END                                 AS move,
           a.horizon_err AS h1, b.horizon_err AS h2, a.canvas_err AS c1, b.canvas_err AS c2
    FROM first_look a
    JOIN last_look b USING (location_id, target_date)
    WHERE b.run_at - a.run_at >= interval '3 hours'
),
by_day AS (
    SELECT target_date, avg(h2 - h1) AS change FROM pairs
    WHERE h1 IS NOT NULL AND h2 IS NOT NULL GROUP BY target_date
),
labelled AS (
    SELECT p.*, d.change, to_char(p.target_date, 'YYYY-MM') AS month FROM pairs p LEFT JOIN by_day d USING (target_date)
    UNION ALL
    SELECT p.*, d.change, 'wait 8h or more' FROM pairs p LEFT JOIN by_day d USING (target_date) WHERE p.wait >= 8
)
SELECT month, count(DISTINCT target_date) AS days, count(*) AS sunsets,
       round(avg(first_lead)::numeric, 1) AS first_h_before, round(avg(last_lead)::numeric, 1) AS last_h_before,
       round(100.0 * count(*) FILTER (WHERE abs(move) >= 2) / NULLIF(count(move), 0), 1) AS moved_2_plus_pct,
       round(100.0 * count(*) FILTER (WHERE move >= 2) / NULLIF(count(move), 0), 1)      AS up_2_pct,
       round(100.0 * count(*) FILTER (WHERE move <= -2) / NULLIF(count(move), 0), 1)     AS down_2_pct,
       count(DISTINCT target_date) FILTER (WHERE change IS NOT NULL)                     AS checked_days,
       round(avg(h1) FILTER (WHERE h2 IS NOT NULL), 1) AS horizon_err_first,
       round(avg(h2) FILTER (WHERE h1 IS NOT NULL), 1) AS horizon_err_last,
       round(avg(c1) FILTER (WHERE c2 IS NOT NULL), 1) AS canvas_err_first,
       round(avg(c2) FILTER (WHERE c1 IS NOT NULL), 1) AS canvas_err_last,
       round(100.0 * count(DISTINCT target_date) FILTER (WHERE change < 0)
             / NULLIF(count(DISTINCT target_date) FILTER (WHERE change IS NOT NULL), 0), 0) AS later_closer_pct_days
FROM labelled GROUP BY month ORDER BY month;

-- 2. How the forecast sharpens as sunset nears. Each look is set against the LAST look at the same sunset:
--    *_extra = how many points further from the truth it was. A morning look sits about 8 hours before sunset in
--    midwinter and 13 in midsummer; the overnight look about 11 and 21.
WITH looks AS (
    SELECT f.location_id, f.target_date, f.forecast_run_at AS run_at,
           extract(epoch FROM f.solar_event_time - f.forecast_run_at) / 3600 AS lead,
           abs(f.solar_low_cloud - v.horizon_low_cloud)                      AS horizon_err,
           abs(GREATEST(f.mid_cloud, f.high_cloud)
               - GREATEST(v.observer_mid_cloud, v.observer_high_cloud))      AS canvas_err,
           (f.solar_low_cloud >= 60) <> (v.horizon_low_cloud >= 60)          AS wrong_call
    FROM forecast_evaluation f
    JOIN cloud_verification v ON v.forecast_evaluation_id = f.id
    WHERE f.target_type = 'SUNSET' AND f.days_ahead <= 1
      AND f.forecast_run_at < f.solar_event_time
      AND f.solar_low_cloud IS NOT NULL AND v.horizon_low_cloud IS NOT NULL
),
last_look AS (
    SELECT DISTINCT ON (location_id, target_date) * FROM looks ORDER BY location_id, target_date, run_at DESC
),
banded AS (
    SELECT CASE WHEN extract(month FROM l.target_date) BETWEEN 4 AND 9 THEN 'Apr-Sep' ELSE 'Oct-Mar' END AS season,
           CASE WHEN l.lead < 3 THEN '00-03' WHEN l.lead < 6 THEN '03-06' WHEN l.lead < 9 THEN '06-09'
                WHEN l.lead < 12 THEN '09-12' WHEN l.lead < 15 THEN '12-15' WHEN l.lead < 18 THEN '15-18'
                WHEN l.lead < 24 THEN '18-24' ELSE '24+' END AS hours_before,
           l.target_date, l.horizon_err, l.canvas_err, l.wrong_call,
           l.horizon_err - z.horizon_err AS h_extra, l.canvas_err - z.canvas_err AS c_extra,
           l.wrong_call::int - z.wrong_call::int AS w_extra
    FROM looks l
    JOIN last_look z USING (location_id, target_date)
    WHERE l.run_at < z.run_at
)
-- wrong_call = the wrong side of 60% low cloud at the horizon, the line where the app rules a sunset out.
SELECT season, hours_before, count(DISTINCT target_date) AS days, count(*) AS looks,
       round(avg(horizon_err), 1) AS horizon_err, round(avg(h_extra), 1) AS horizon_extra,
       round(avg(canvas_err), 1)  AS canvas_err,  round(avg(c_extra), 1) AS canvas_extra,
       round(100.0 * avg(wrong_call::int), 1) AS wrong_call_pct, round(100.0 * avg(w_extra), 1) AS wrong_call_extra
FROM banded GROUP BY season, hours_before ORDER BY season, hours_before;

ROLLBACK;
