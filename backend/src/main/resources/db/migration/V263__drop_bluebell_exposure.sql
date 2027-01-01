-- V263: drops locations.bluebell_exposure, which V257 left in place, unmapped, for a rollback.
--
-- ROLLBACK RULE (prod runs ddl-auto: validate): releases before v2.48.0 map this column, so they can no longer start
-- on this database. v2.48.0 and later do not map it. Going back further means restoring a database dump too.
ALTER TABLE locations DROP COLUMN IF EXISTS bluebell_exposure;
