-- Measurement for docs/engineering/weak-scores-cap-plan.md, phase 0. Read-only apart from session temp tables.
-- Run whole on production:  psql "$DATABASE_URL" -f weak-scores-cap.sql > weak-scores-cap.txt
-- "Weak" is under 55 for both scores, the place card's own cut (frontend scoreWord).
-- Reads Claude's own star (sky_rating_uncapped, V252, where the cap fired), so it still works after the cap.
-- 30 days, because the skip records that retract a stale star are pruned after that.
\set days 30

-- 0. The morning that started this: every run for it, then the exact message behind the card as seen (06:22 on 31 December).
SELECT e.id, e.scored_at, e.evaluation_model, e.days_ahead, e.rating, e.sky_rating,
       e.fiery_sky_potential AS fiery, e.golden_hour_potential AS golden,
       e.solar_low_cloud AS s_low, e.solar_mid_cloud AS s_mid, e.solar_high_cloud AS s_high,
       e.far_solar_low_cloud AS far_low, e.solar_trend_earliest_low_cloud AS trend_from,
       e.solar_trend_building AS building, e.upwind_current_low_cloud AS upwind_now,
       e.upwind_event_low_cloud AS upwind_event, e.summary
FROM forecast_evaluation e JOIN locations l ON l.id = e.location_id
WHERE l.name = 'Little Langdale Tarn' AND e.target_date = DATE '2027-01-01' AND e.target_type = 'SUNRISE'
ORDER BY e.scored_at;

SELECT p.evaluation_id, p.user_message
FROM forecast_evaluation_prompt p
JOIN forecast_evaluation e ON e.id = p.evaluation_id
JOIN locations l ON l.id = e.location_id
WHERE l.name = 'Little Langdale Tarn' AND e.target_date = DATE '2027-01-01' AND e.target_type = 'SUNRISE'
  AND e.scored_at <= TIMESTAMPTZ '2026-12-31 06:22+00' AND e.sky_rating IS NOT NULL
ORDER BY e.forecast_run_at DESC, e.id DESC LIMIT 1;

-- One row per slot: the newest run available before the event, chosen first (a stand-down counts as a run) and only
-- then kept if it has a sky rating, as AsOfEventResolver does. Slots retracted by a later stability skip are dropped.
CREATE TEMP TABLE slot AS
WITH newest AS (
  SELECT DISTINCT ON (e.location_id, e.target_date, e.target_type) e.*, l.name AS place, l.region_id, l.mist_prone
  FROM forecast_evaluation e JOIN locations l ON l.id = e.location_id
  WHERE e.target_date BETWEEN CURRENT_DATE - :days AND CURRENT_DATE - 1
    AND e.target_type IN ('SUNRISE', 'SUNSET')
    AND (e.rating IS NOT NULL OR e.triage_reason IS NOT NULL)
    AND e.scored_at <= e.solar_event_time AT TIME ZONE 'UTC'
  ORDER BY e.location_id, e.target_date, e.target_type, e.forecast_run_at DESC, e.id DESC)
SELECT n.id, n.location_id, n.place, n.region_id, n.target_date, n.target_type, n.evaluation_model AS model,
       COALESCE(n.sky_rating_uncapped, n.sky_rating) AS sky_rating, n.fiery_sky_potential AS fiery, n.golden_hour_potential AS golden,
       n.solar_low_cloud AS s_low, n.solar_mid_cloud AS s_mid, n.solar_trend_building AS building,
       n.upwind_current_low_cloud AS upwind_now, n.upwind_event_low_cloud AS upwind_event, n.headline, n.summary,
       (n.fiery_sky_potential < 55 AND n.golden_hour_potential < 55) AS both_weak,
       (COALESCE(a.inversion_score, 0) >= 7
        OR (n.mist_prone AND n.target_type = 'SUNRISE' AND COALESCE(a.mist_potential, '') = 'LIKELY')) AS foreground,
       COALESCE(a.coastal_mist_band, '') = 'LIGHT' AS coastal_mist
FROM newest n
LEFT JOIN slot_atmosphere a ON a.location_id = n.location_id AND a.evaluation_date = n.target_date
     AND a.event_type = n.target_type
WHERE n.sky_rating IS NOT NULL AND n.fiery_sky_potential IS NOT NULL AND n.golden_hour_potential IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM forecast_run_disposition d
    WHERE d.location_name = n.place AND d.evaluation_date = n.target_date AND d.event_type = n.target_type
      AND d.disposition = 'SKIPPED_STABILITY' AND d.created_at <= n.solar_event_time AT TIME ZONE 'UTC'
      AND d.created_at > n.forecast_run_at AT TIME ZONE 'UTC');

-- The groups compared in 3 and 4. A 5 is kept apart: its horizon is clearer by definition.
CREATE TEMP TABLE grouped AS
SELECT s.*, CASE WHEN sky_rating >= 4 AND both_weak THEN 'a. weak 4/5' WHEN sky_rating = 4 THEN 'b. sound 4'
                 WHEN sky_rating = 5 THEN 'd. sound 5' ELSE 'c. 3' END AS cohort
FROM slot s WHERE sky_rating >= 3 AND NOT foreground;

-- 1. How common: Worth it skies with both scores Weak, by model.
SELECT model, count(*) FILTER (WHERE sky_rating >= 4) AS worth_it,
       count(*) FILTER (WHERE sky_rating >= 4 AND both_weak) AS both_weak,
       round(100.0 * count(*) FILTER (WHERE sky_rating >= 4 AND both_weak)
             / NULLIF(count(*) FILTER (WHERE sky_rating >= 4), 0), 1) AS pct_weak,
       count(DISTINCT target_date) FILTER (WHERE sky_rating >= 4 AND both_weak) AS weak_dates,
       count(*) FILTER (WHERE sky_rating >= 4 AND both_weak AND foreground) AS weak_but_exempt,
       count(*) FILTER (WHERE sky_rating >= 4 AND both_weak AND coastal_mist) AS weak_coastal_mist_not_exempt
FROM slot GROUP BY model ORDER BY model;

-- 2. What they look like: the prompt's thick-mid "rate 4" case, and the upwind bank. An upwind bank still forecast to be
--    there at the event (50 or more) carries hard score ceilings; one forecast to clear only costs Red Sky points.
SELECT model, (s_low < 20 AND s_mid > 80) AS thick_mid_rule,
       CASE WHEN COALESCE(upwind_now, 0) < 60 THEN 'no bank' WHEN upwind_event >= 50 THEN 'bank, stays'
            WHEN upwind_event >= 25 THEN 'bank, unsure' ELSE 'bank, clears' END AS upwind,
       count(*) AS slots, count(DISTINCT target_date) AS dates,
       round(avg(fiery)) AS fiery, round(avg(golden)) AS golden
FROM grouped WHERE cohort = 'a. weak 4/5' GROUP BY 1, 2, 3 ORDER BY 1, slots DESC;

-- 3. Did the gap at the horizon exist? Observed (reanalysis) low cloud. Averaged per date first, and only over dates
--    where the group also has weak 4s to compare with, so one widespread cloudy morning counts once.
WITH per_date AS (
  SELECT g.model, g.cohort, g.target_date, count(*) AS slots, avg(v.horizon_low_cloud) AS seen
  FROM grouped g JOIN cloud_verification v ON v.forecast_evaluation_id = g.id
  WHERE v.horizon_low_cloud IS NOT NULL GROUP BY 1, 2, 3)
SELECT o.model, o.cohort AS compared_with, count(*) AS shared_dates, sum(w.slots) AS weak_slots,
       sum(o.slots) AS other_slots, round(avg(w.seen)) AS weak_seen_low, round(avg(o.seen)) AS other_seen_low,
       round(avg(w.seen - o.seen), 1) AS weak_minus_other, round(stddev(w.seen - o.seen), 1) AS spread_across_dates
FROM per_date w JOIN per_date o ON o.model = w.model AND o.target_date = w.target_date AND o.cohort <> w.cohort
WHERE w.cohort = 'a. weak 4/5' GROUP BY 1, 2 ORDER BY 1, 2;

-- 4. What people who were there said.
SELECT g.model, g.cohort, count(*) AS ratings, count(DISTINCT g.target_date) AS dates,
       round(avg(o.rating), 2) AS mean_seen, count(*) FILTER (WHERE o.rating >= 4) AS seen_4_plus
FROM grouped g JOIN outcome_rating o ON o.location_id = g.location_id
     AND o.event_date = g.target_date AND o.event_type = g.target_type
WHERE o.rating IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2;

-- 5. What the cap would do to a region's window: how many lose some, or all, of their Worth it skies.
SELECT count(*) AS region_windows_with_a_4, count(*) FILTER (WHERE kept < had) AS lose_some,
       count(*) FILTER (WHERE kept = 0) AS lose_all
FROM (SELECT region_id, target_date, target_type, count(*) FILTER (WHERE sky_rating >= 4) AS had,
             count(*) FILTER (WHERE sky_rating >= 4 AND (NOT both_weak OR foreground)) AS kept
      FROM slot WHERE model = 'HAIKU_55_T' GROUP BY 1, 2, 3) w
WHERE had > 0;

-- 6. Twenty to read by hand, one per date where possible, with the sentence a reader would see under "Maybe".
SELECT place, target_date, target_type, model, sky_rating, fiery, golden, s_low, s_mid, upwind_now, headline, summary
FROM (SELECT g.*, row_number() OVER (PARTITION BY target_date ORDER BY md5(id::text)) AS n
      FROM grouped g WHERE cohort = 'a. weak 4/5') x
ORDER BY n, md5(id::text) LIMIT 20;
