-- Skipped-slot drift export (Part C): every forecast_run_disposition row, with the three triage inputs Part B stores.
-- Plan: docs/engineering/skipped-slot-drift-plan.md section 5. READ-ONLY: a single SELECT inside COPY, writes nothing.
-- Run it the same day as export_forecasts.sql (rows are pruned after 30 days):
--   docker exec -i goldenhour-db psql -X -U goldenhour -d goldenhour -v ON_ERROR_STOP=1 -f - < export_dispositions.sql > p1_dispositions.csv
-- created_at is TIMESTAMP WITH TIME ZONE (a database default); it is converted to naive UTC and emitted as ISO text with
-- no zone, the same convention as forecast_evaluation.forecast_run_at in export_forecasts.sql.
-- solar_low_cloud / far_solar_low_cloud / low_cloud are NULL on rows written before V236 and wherever triage never ran.
-- Only the disposition's own columns plus the location's coordinates, types and region (read by drift.py's neighbour split).
COPY (
    SELECT
        d.id                                    AS disposition_id,
        d.job_run_id                            AS job_run_id,
        d.location_id                           AS location_id,
        d.location_name                         AS location_name,
        d.evaluation_date                       AS evaluation_date,
        d.event_type                            AS event_type,
        d.days_ahead                            AS days_ahead,
        d.disposition                           AS disposition,
        d.detail                                AS detail,
        d.solar_low_cloud                       AS solar_low_cloud,
        d.far_solar_low_cloud                   AS far_solar_low_cloud,
        d.low_cloud                             AS low_cloud,
        to_char(d.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') AS created_at,
        l.lat                                   AS loc_lat,
        l.lon                                   AS loc_lon,
        (SELECT string_agg(llt.location_type, ',' ORDER BY llt.location_type)
           FROM location_location_type llt
          WHERE llt.location_id = l.id)         AS loc_types,
        r.name                                  AS region_name
    FROM forecast_run_disposition d
    LEFT JOIN locations l ON l.id = d.location_id
    LEFT JOIN regions r ON r.id = l.region_id
    WHERE d.event_type IN ('SUNRISE', 'SUNSET')
    ORDER BY d.created_at, d.id
) TO STDOUT WITH CSV HEADER;
