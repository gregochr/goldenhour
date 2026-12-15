-- V234: a "No clouds" tag when rating a sunrise or sunset.
--
-- SeenTag gains CLEAR: a clear sky with nothing to catch the light, told apart from FLAT (a grey,
-- blank sky). outcome_rating.seen stays VARCHAR(10) ('INVERSION' is the longest; CLEAR is shorter),
-- so only the value CHECK from V187 is widened. ck_outcome_rating_seen_pairs_rating is left alone:
-- CLEAR is a sighting tag, so it goes with a star and never with "didn't see it".
ALTER TABLE outcome_rating DROP CONSTRAINT ck_outcome_rating_seen;
ALTER TABLE outcome_rating ADD CONSTRAINT ck_outcome_rating_seen
    CHECK (seen IS NULL OR seen IN ('COLOUR', 'MIST', 'INVERSION', 'FLAT', 'CLEAR', 'NOT_SEEN'));
