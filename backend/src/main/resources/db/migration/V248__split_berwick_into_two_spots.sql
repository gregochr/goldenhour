-- V248: "Berwick-Upon-Tweed" becomes two photography spots (owner, 2026-12-28).
--
--   * The existing row BECOMES "Berwick Pier & Lighthouse": renamed and moved, same id, so its history,
--     ratings by id, favourites, plans, sub-region and coastal, tide and surge settings stay with it.
--   * A NEW row "Berwick Bridges" (Old Bridge, Royal Tweed Bridge, Royal Border Bridge).
--
-- Pier: 55.7656, -1.9888, planning.data.gov.uk's point for the listed pier. Bridges: 55.7688, -2.0049, the
-- published centre of a 1949 aerial photograph of the three bridges (NCAP / Historic England EAW022832).
--
-- Production locations are admin-managed, so nothing is assumed and nothing here raises. Names are compared
-- as the app's name guard compares them: lower case, apostrophes dropped, every other run of punctuation or
-- spaces one space. The SOURCE is "Berwick-Upon-Tweed", "Berwick-on-Tweed" or "Berwick" (any case or
-- punctuation) lying at Berwick. The branches:
--
--   1. more than one SOURCE row          -> WARNING, nothing changes (which one to move is a guess);
--   2. a pier row already exists
--        a. and a SOURCE row too         -> WARNING, nothing changes (two candidates; the owner merges);
--        b. and no SOURCE row            -> the pier was renamed by hand: only add the bridges if missing;
--   3. one SOURCE row, no pier row       -> rename and move it, then add the bridges if missing. A bridges
--                                           row that already exists is left exactly as it is;
--   4. neither                           -> nothing changes (a database built from migrations alone, or a
--                                           spelling this file does not know: WARNING).
--
-- What follows the move is what LocationService.update does for a moved pin, and no more:
--   * grid_lat / grid_lng cleared (the nightly grid_cell_backfill job or a briefing build refills them);
--   * with no drive point, the pin is the routing point, so the stored drive times are deleted and
--     drive_target_changed_at is stamped. With a drive point (typed by hand, kept) they still describe it;
--   * tide_extreme rows stay: the app re-reads WorldTides on a tide point change, which SQL cannot do, and
--     it keeps tides stored for a point under 2 km away; the weekly refresh replaces the forward window;
--   * a rename has no cascade. Name-keyed rows (cached_evaluation and daily_briefing_cache JSON,
--     forecast_run_disposition, evaluation_delta_log, stability_snapshot) keep the old name, as after an
--     admin rename.
-- Elevation, Bortle, drive point, parking spots, access note, tide point and valley floor are left alone.
--
-- The new row is a river spot in the tidal estuary, about a kilometre in from the pier: LANDSCAPE, sunrise and
-- sunset, no tide preference (the app only allows one on a SEASCAPE) and is_coastal_tidal FALSE with no
-- surge parameters, which are open-sea figures. overlooks_water is FALSE: V86 does not count a river.
-- elevation_m, bortle_class and the grid cell are NULL rather than guessed.

DO $$
DECLARE
    pier_name    CONSTANT TEXT := 'Berwick Pier & Lighthouse';
    bridges_name CONSTANT TEXT := 'Berwick Bridges';
    now_utc      CONSTANT TIMESTAMP := (now() AT TIME ZONE 'utc');
    source_ids   BIGINT[];
    pier_ids     BIGINT[];
    bridge_count INTEGER;
    anchor       locations%ROWTYPE;
    north_region BIGINT;
    sub_area     BIGINT;
    bridges_id   BIGINT;
BEGIN
    CREATE TEMP TABLE v248_name ON COMMIT DROP AS
    SELECT id, lat, lon,
           btrim(regexp_replace(lower(replace(replace(name, '''', ''), '’', '')),
                                '[^[:alnum:]]+', ' ', 'g')) AS folded
    FROM locations;

    SELECT array_agg(id ORDER BY id) INTO source_ids
    FROM v248_name
    WHERE folded IN ('berwick upon tweed', 'berwick on tweed', 'berwick')
      AND lat BETWEEN 55.72 AND 55.82
      AND lon BETWEEN -2.08 AND -1.92;

    SELECT array_agg(id ORDER BY id) INTO pier_ids
    FROM v248_name
    WHERE folded IN ('berwick pier lighthouse', 'berwick pier and lighthouse', 'berwick pier');

    SELECT count(*) INTO bridge_count FROM v248_name WHERE folded = 'berwick bridges';

    IF cardinality(source_ids) > 1 THEN
        RAISE WARNING 'V248: % rows look like Berwick-Upon-Tweed (ids %); nothing changed. Split by hand.',
            cardinality(source_ids), source_ids;
        RETURN;
    END IF;

    IF pier_ids IS NOT NULL AND source_ids IS NOT NULL THEN
        RAISE WARNING 'V248: a Berwick pier row (ids %) and Berwick-Upon-Tweed (id %) both exist; nothing changed.',
            pier_ids, source_ids[1];
        RETURN;
    END IF;

    IF pier_ids IS NULL AND source_ids IS NULL THEN
        IF EXISTS (SELECT 1 FROM v248_name WHERE folded LIKE '%berwick%') THEN
            RAISE WARNING 'V248: no row recognised as Berwick-Upon-Tweed at Berwick; nothing changed.';
        ELSE
            RAISE NOTICE 'V248: no Berwick location; nothing to split.';
        END IF;
        RETURN;
    END IF;

    SELECT * INTO anchor FROM locations WHERE id = COALESCE(source_ids[1], pier_ids[1]);

    IF source_ids IS NOT NULL THEN
        UPDATE locations
        SET name = pier_name, lat = 55.7656, lon = -1.9888, grid_lat = NULL, grid_lng = NULL
        WHERE id = anchor.id;

        IF anchor.drive_point_name IS NULL OR anchor.drive_point_lat IS NULL
                OR anchor.drive_point_lon IS NULL THEN
            UPDATE locations SET drive_target_changed_at = now_utc WHERE id = anchor.id;
            DELETE FROM user_drive_time WHERE location_id = anchor.id;
            DELETE FROM region_drive_time WHERE location_id = anchor.id;
        END IF;
        RAISE NOTICE 'V248: location % renamed from "%" to "%" and moved from %, %.',
            anchor.id, anchor.name, pier_name, anchor.lat, anchor.lon;
    END IF;

    -- The northern region under any of the names a database may hold (V137); else the pier's own region.
    SELECT id INTO north_region FROM regions WHERE name = 'Northumberland & Tyneside';
    IF north_region IS NULL AND (SELECT count(*) FROM regions
            WHERE name IN ('Northumberland', 'North East England')) = 1 THEN
        SELECT id INTO north_region FROM regions WHERE name IN ('Northumberland', 'North East England');
    END IF;
    north_region := COALESCE(north_region, anchor.region_id);

    -- Berwick & Holy Island; if it has been renamed, the pier's own sub-region when that is in the region.
    SELECT id INTO sub_area FROM area
    WHERE kind = 'SUB_REGION' AND name = 'Berwick & Holy Island' AND region_id = north_region;
    IF sub_area IS NULL THEN
        SELECT a.id INTO sub_area
        FROM location_sub_region m JOIN area a ON a.id = m.area_id
        WHERE m.location_id = anchor.id AND a.region_id = north_region;
    END IF;

    -- A pier row that somehow has no sub-region gets one, only where the region matches. Never reassigned.
    INSERT INTO location_sub_region (location_id, area_id)
    SELECT l.id, a.id FROM locations l JOIN area a ON a.id = sub_area AND a.region_id = l.region_id
    WHERE l.id = anchor.id
    ON CONFLICT (location_id) DO NOTHING;

    IF bridge_count > 0 THEN
        RAISE NOTICE 'V248: "%" already exists; left as it is.', bridges_name;
        RETURN;
    END IF;

    -- Switched on only if the row it comes from is, and never in a switched-off region.
    INSERT INTO locations (name, lat, lon, region_id, enabled, is_coastal_tidal, overlooks_water,
                           consecutive_failures, created_at, drive_target_changed_at)
    VALUES (bridges_name, 55.7688, -2.0049, north_region,
            anchor.enabled AND COALESCE((SELECT enabled FROM regions WHERE id = north_region), TRUE),
            FALSE, FALSE, 0, now_utc, now_utc)
    RETURNING id INTO bridges_id;

    INSERT INTO location_location_type (location_id, location_type) VALUES (bridges_id, 'LANDSCAPE');
    INSERT INTO location_solar_event_type (location_id, solar_event_type)
    VALUES (bridges_id, 'SUNRISE'), (bridges_id, 'SUNSET');

    IF sub_area IS NOT NULL THEN
        INSERT INTO location_sub_region (location_id, area_id) VALUES (bridges_id, sub_area);
    ELSE
        RAISE WARNING 'V248: no Berwick & Holy Island sub-region found; "%" has none. Set it in the admin UI.',
            bridges_name;
    END IF;
    RAISE NOTICE 'V248: added "%" as location %.', bridges_name, bridges_id;
END
$$;
