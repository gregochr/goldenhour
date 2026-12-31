-- V257: bluebells are an ordinary season row (V255) ticked on places, so the pieces built for them alone go: the
-- BLUEBELL location type and the BLUEBELL forecast_type row (docs/engineering/place-highlights-plan.md). The season
-- links are not touched: V255 made them, and the owner may since have changed them.
--
-- locations.bluebell_exposure STAYS, nullable and no longer mapped. ROLLBACK RULE (prod runs ddl-auto: validate): an
-- older image must still validate against the newer schema, and the previous release (v2.47.8) still maps it. The
-- column is dropped in the release AFTER the one that carries this migration, once no supported image maps it. The two
-- DELETEs are safe for v2.47.8: it does not map forecast_type, and with no BLUEBELL-typed place it rates and writes no
-- bluebell score.
--
-- It stops, changing nothing, rather than lose something:
--   * a BLUEBELL place with no LANDSCAPE, SEASCAPE, WATERFALL or WOODLAND type. With the type gone it would be left
--     untyped (treated as a plain colour place) or wildlife-only, and its place in the briefing would change.
--   * a forecast_score row of the retired forecast type, or a job_run of the retired BLUEBELL_GLOSS run type: the
--     code can no longer read either.
DO $$
DECLARE
    stranded TEXT;
    scores   BIGINT;
    runs     BIGINT;
BEGIN
    SELECT string_agg(l.name, ', ' ORDER BY l.name)
    INTO stranded
    FROM locations l
    WHERE EXISTS (SELECT 1 FROM location_location_type t
                  WHERE t.location_id = l.id AND t.location_type = 'BLUEBELL')
      AND NOT EXISTS (SELECT 1 FROM location_location_type t
                      WHERE t.location_id = l.id
                        AND t.location_type IN ('LANDSCAPE', 'SEASCAPE', 'WATERFALL', 'WOODLAND'));
    IF stranded IS NOT NULL THEN
        RAISE EXCEPTION 'V257: give each of these places a LANDSCAPE, SEASCAPE, WATERFALL or WOODLAND type first: %',
            stranded;
    END IF;

    SELECT COUNT(*)
    INTO scores
    FROM forecast_score s
    JOIN forecast_type f ON f.id = s.forecast_type_id
    WHERE f.code = 'BLUEBELL';
    IF scores > 0 THEN
        RAISE EXCEPTION 'V257: % forecast_score rows still use the retired BLUEBELL forecast type', scores;
    END IF;

    SELECT COUNT(*) INTO runs FROM job_run WHERE run_type = 'BLUEBELL_GLOSS';
    IF runs > 0 THEN
        RAISE EXCEPTION 'V257: % job_run rows still use the retired BLUEBELL_GLOSS run type', runs;
    END IF;
END $$;

DELETE FROM location_location_type WHERE location_type = 'BLUEBELL';
DELETE FROM forecast_type WHERE code = 'BLUEBELL';
