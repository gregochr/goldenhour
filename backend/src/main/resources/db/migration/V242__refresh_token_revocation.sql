-- Why a refresh token was revoked, when a renewal first swapped it, and which row replaced it.
--
-- Additive and nullable only, with no rewrite of existing rows. A row written before this migration
-- (or by the previous release, after a rollback) holds NULL in all three, and is judged exactly as
-- it was before. The previous release does not map these columns: its inserts leave them NULL and its
-- queries never read them, so it keeps working on the migrated schema.
ALTER TABLE refresh_token ADD COLUMN revoked_reason VARCHAR(32);
ALTER TABLE refresh_token ADD COLUMN rotated_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE refresh_token ADD COLUMN replaced_by_id BIGINT;
