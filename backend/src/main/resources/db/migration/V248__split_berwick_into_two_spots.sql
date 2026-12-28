-- V248: "Berwick-Upon-Tweed" becomes two photography spots (owner, 2026-12-28).
--
--   * The existing row BECOMES "Berwick Pier & Lighthouse": renamed and moved, same id, so its history,
--     ratings by id, favourites, plans, sub-region and coastal, tide and surge settings stay with it.
--   * A NEW row "Berwick Bridges" (Old Bridge, Royal Tweed Bridge, Royal Border Bridge).
--
-- Pier: 55.7656, -1.9888, planning.data.gov.uk's point for the listed pier. Bridges: 55.7685, -2.0061, the
-- town end of the Old Bridge in planning.data.gov.uk's outline of listed building 1041695. It is on land, which
-- matters because the pin is also the routing point for directions and drive times.
--
-- The pier joins big seas (V188's columns; owner, 2026-12-28): PIER, "Berwick Pier", faces 45. The bearing is an
-- ESTIMATE of the direction the sea comes from when it breaks over the pier: the line from the pier point to the
-- lighthouse (55.7649, -1.9852) runs about 109, so the north flank faces about 19; V60's shore normal for Berwick
-- is 65; 45 lies between them and is V188's figure for Roker. Only empty columns are filled, on the renamed row
-- or on a pier row renamed by hand; a value already there is never overwritten.
--
-- Production locations are admin-managed, so nothing is assumed and nothing here raises. Names are compared
-- as the app's name guard compares them: lower case, apostrophes dropped, every other run of punctuation or
-- spaces one space. The SOURCE is "Berwick-Upon-Tweed", "Berwick-on-Tweed" or "Berwick" (any case or
-- punctuation) lying at Berwick. The branches:
--
--   1. more than one SOURCE row          -> WARNING, nothing changes (which one to move is a guess);
--   2. a pier row already exists
--        a. and a SOURCE row too         -> WARNING, nothing changes (two candidates; the owner merges);
--        b. and no SOURCE row            -> the pier was renamed by hand: fill its empty big-seas columns,
--                                           give it a region or sub-region if it has none, and add the
--                                           bridges if missing;
--   3. one SOURCE row, no pier row       -> rename and move it, then add the bridges if missing. A bridges
--                                           row that already exists is left exactly as it is;
--   4. neither                           -> nothing changes (a database built from migrations alone, or a
--                                           spelling this file does not know: WARNING).
--
-- The two new names are also checked as NameNamespaceGuard would: against location aliases and named areas
-- (and sub-regions). Either clash raises a WARNING naming it. The pier is still renamed: the clash only makes
-- Ask ambiguous, and leaving the town row in place would lose the split the owner asked for. The bridges are
-- NOT inserted: the admin UI would refuse to create that place, and a migration should not make one the app
-- forbids. The owner clears the clash and adds it by hand.
--
-- What follows the move is what LocationService.update does for a moved pin, and no more:
--   * grid_lat / grid_lng cleared (the nightly grid_cell_backfill job or a briefing build refills them);
--   * with no drive point, the pin is the routing point, so the stored drive times are deleted and
--     drive_target_changed_at is stamped. With a drive point (typed by hand, kept) they still describe it;
--   * tide_extreme rows stay: the app re-reads WorldTides on a tide point change, which SQL cannot do, and
--     it keeps tides stored for a point under 2 km away; the weekly refresh replaces the forward window;
--   * the old name is kept as an alias of the pier (the one thing added to an admin rename), unless the
--     admin UI would refuse that alias;
--   * a rename has no cascade. Name-keyed rows (cached_evaluation and daily_briefing_cache JSON,
--     forecast_run_disposition, evaluation_delta_log, stability_snapshot) keep the old name, as after an
--     admin rename.
-- Elevation, Bortle, drive point, parking spots, access note, tide point and valley floor are left alone.
--
-- The new row is a river spot in the tidal estuary, about a kilometre in from the pier: LANDSCAPE, sunrise and
-- sunset, the pier's Bortle class and sky brightness (about a kilometre away, the same lightpollutionmap
-- reading; without a Bortle class it is left out of the night features and no schedule fills one), no tide
-- preference (the app only allows one on a SEASCAPE) and is_coastal_tidal FALSE with no
-- surge parameters, which are open-sea figures. overlooks_water is FALSE: V86 does not count a river.
-- elevation_m and the grid cell are NULL rather than guessed.
--
-- Both places share one region: the pier's own, or, only when it has none, the northern region by name, which
-- the pier is then given too (not when that would leave a switched-on place in a switched-off region).

-- PlaceNames.words as one string: lower case, apostrophes dropped, other runs of punctuation one space.
CREATE FUNCTION pg_temp.v248_fold(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $f$
    SELECT btrim(regexp_replace(lower(replace(replace(t, '''', ''), '’', '')), '[^[:alnum:]]+', ' ', 'g'))
$f$;

DO $$
DECLARE
    pier_name    CONSTANT TEXT := 'Berwick Pier & Lighthouse';
    bridges_name CONSTANT TEXT := 'Berwick Bridges';
    now_utc      CONSTANT TIMESTAMP := (now() AT TIME ZONE 'utc');
    source_ids   BIGINT[];
    pier_ids     BIGINT[];
    bridge_count INTEGER;
    anchor       locations%ROWTYPE;
    v_region     BIGINT;
    old_fold     TEXT;
    clash        TEXT;
    sub_area     BIGINT;
    bridges_id   BIGINT;
BEGIN
    CREATE TEMP TABLE v248_name ON COMMIT DROP AS
    SELECT id, name, lat, lon, pg_temp.v248_fold(name) AS folded
    FROM locations;

    -- Every name of a named area or sub-region.
    CREATE TEMP TABLE v248_area ON COMMIT DROP AS
    SELECT name, pg_temp.v248_fold(name) AS folded FROM area
    UNION ALL
    SELECT alias, pg_temp.v248_fold(alias) FROM area_alias;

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
        -- A location alias equal to the new name (not the row's own), or an area name inside it.
        SELECT string_agg(c.what, ', ') INTO clash FROM (
            SELECT 'location alias "' || alias || '"' AS what FROM location_alias
            WHERE location_id <> anchor.id AND pg_temp.v248_fold(alias) = pg_temp.v248_fold(pier_name)
            UNION ALL
            SELECT 'named area "' || name || '"' FROM v248_area
            WHERE folded <> ''
              AND position(' ' || folded || ' ' IN ' ' || pg_temp.v248_fold(pier_name) || ' ') > 0
        ) c;
        IF clash IS NOT NULL THEN
            RAISE WARNING 'V248: "%" clashes with %; renamed anyway. Clear the clash in the admin UI.',
                pier_name, clash;
        END IF;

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

        -- Keep the old name findable, under the rules of LocationAliasService: at most 80 characters, not
        -- already a name of any location (this one's aliases included) and containing no area name.
        old_fold := pg_temp.v248_fold(anchor.name);
        IF length(btrim(anchor.name)) <= 80
                AND NOT EXISTS (SELECT 1 FROM locations
                                WHERE id <> anchor.id AND pg_temp.v248_fold(name) = old_fold)
                AND NOT EXISTS (SELECT 1 FROM location_alias WHERE pg_temp.v248_fold(alias) = old_fold)
                AND NOT EXISTS (SELECT 1 FROM v248_area
                                WHERE folded <> ''
                                  AND position(' ' || folded || ' ' IN ' ' || old_fold || ' ') > 0) THEN
            INSERT INTO location_alias (location_id, alias) VALUES (anchor.id, btrim(anchor.name));
        ELSE
            RAISE NOTICE 'V248: "%" not added as an alias of location %; it is already in use as a name.',
                anchor.name, anchor.id;
        END IF;
    END IF;

    -- Big seas, on the renamed row or the pier renamed by hand. Empty columns only: nothing is overwritten.
    UPDATE locations
    SET coastal_structure = COALESCE(coastal_structure, 'PIER'),
        structure_faces_deg = COALESCE(structure_faces_deg, 45),
        structure_label = COALESCE(structure_label, 'Berwick Pier')
    WHERE id = anchor.id
      AND (coastal_structure IS NULL OR structure_faces_deg IS NULL OR structure_label IS NULL);

    -- The pier's own region; only when it has none, the northern one under any name a database may hold (V137).
    v_region := anchor.region_id;
    IF v_region IS NULL THEN
        SELECT id INTO v_region FROM regions WHERE name = 'Northumberland & Tyneside';
        IF v_region IS NULL AND (SELECT count(*) FROM regions
                WHERE name IN ('Northumberland', 'North East England')) = 1 THEN
            SELECT id INTO v_region FROM regions WHERE name IN ('Northumberland', 'North East England');
        END IF;
        UPDATE locations SET region_id = v_region
        WHERE id = anchor.id
          AND (NOT enabled OR COALESCE((SELECT enabled FROM regions WHERE id = v_region), TRUE));
    END IF;

    -- Berwick & Holy Island; if it has been renamed, the pier's own sub-region when that is in the region.
    SELECT id INTO sub_area FROM area
    WHERE kind = 'SUB_REGION' AND name = 'Berwick & Holy Island' AND region_id = v_region;
    IF sub_area IS NULL THEN
        SELECT a.id INTO sub_area
        FROM location_sub_region m JOIN area a ON a.id = m.area_id
        WHERE m.location_id = anchor.id AND a.region_id = v_region;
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

    -- What the admin UI would refuse for a new place: a location alias equal to the name, or an area name in it.
    SELECT string_agg(c.what, ', ') INTO clash FROM (
        SELECT 'location alias "' || alias || '" of location ' || location_id AS what FROM location_alias
        WHERE pg_temp.v248_fold(alias) = pg_temp.v248_fold(bridges_name)
        UNION ALL
        SELECT 'named area "' || name || '"' FROM v248_area
        WHERE folded <> ''
          AND position(' ' || folded || ' ' IN ' ' || pg_temp.v248_fold(bridges_name) || ' ') > 0
    ) c;
    IF clash IS NOT NULL THEN
        RAISE WARNING 'V248: "%" NOT added: it clashes with %. Clear that and add the place by hand.',
            bridges_name, clash;
        RETURN;
    END IF;

    -- Switched on only if the row it comes from is, and never in a switched-off region.
    INSERT INTO locations (name, lat, lon, region_id, enabled, is_coastal_tidal, overlooks_water,
                           consecutive_failures, created_at, drive_target_changed_at,
                           bortle_class, sky_brightness_sqm)
    VALUES (bridges_name, 55.7685, -2.0061, v_region,
            anchor.enabled AND COALESCE((SELECT enabled FROM regions WHERE id = v_region), TRUE),
            FALSE, FALSE, 0, now_utc, now_utc,
            anchor.bortle_class, anchor.sky_brightness_sqm)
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

DROP FUNCTION pg_temp.v248_fold(TEXT);
