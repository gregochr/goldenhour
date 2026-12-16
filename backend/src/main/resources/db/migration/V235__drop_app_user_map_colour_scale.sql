-- V235: drop app_user.map_colour_scale.
--
-- Fell F3a (D4) retired the Map colours setting end to end and unmapped the column, but kept it in the
-- table for one release so the previous image (which still mapped it) could be rolled back to. That
-- release (2.44.5) has gone out, so the column is dropped. Added by V147 (VARCHAR(10), nullable, no default).
ALTER TABLE app_user DROP COLUMN IF EXISTS map_colour_scale;
