-- Night navigation (slice A3): the reader's interests. Sunrise and sunset are always on and not stored.
-- interests_asked_at has no backfill: every existing account is asked once.
ALTER TABLE app_user ADD COLUMN night_sky_events BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE app_user ADD COLUMN dark_sky_nights BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE app_user ADD COLUMN interests_asked_at TIMESTAMP WITH TIME ZONE;
