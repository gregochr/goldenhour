-- V243: access notes (access-notes-plan A1). How to get to a location and what could stop you, admin only.
--
--   location_access_note   at most one row per location (the location id IS the key). Four optional plain-text
--                          sections, a private source, and the date the note was last checked (null: not yet).
--                          Removing the location removes its note. Nothing else references this table, and no
--                          location read joins to it. No note is seeded: the text lives only in the database.

CREATE TABLE location_access_note (
    location_id      BIGINT PRIMARY KEY REFERENCES locations (id) ON DELETE CASCADE,
    before_text      VARCHAR(600),
    parking_text     VARCHAR(600),
    other_hours_text VARCHAR(600),
    tide_text        VARCHAR(600),
    source           VARCHAR(200),
    checked_on       DATE,
    updated_at       TIMESTAMP WITH TIME ZONE NOT NULL
);
