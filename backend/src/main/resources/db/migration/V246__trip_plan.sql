-- V246: a reader's plans for one sunrise or sunset (docs/engineering/plan-a-shoot-plan.md section 3).
--
--   trip_plan        one row per reader, date and SUNRISE|SUNSET. opened_at is when the page opened by itself
--                    (first call wins); outcome_done_at when "How was it?" was finished with.
--   trip_plan_place  the places in a plan. The 4-per-plan cap is enforced by the service under the user row's
--                    lock, not here.
--
-- Deleting the account removes its plans; deleting a location removes it from every plan (a plan left with no
-- place is never served). Nothing about the forecast is stored: the page reads the latest ratings.

CREATE TABLE trip_plan (
    id              BIGSERIAL PRIMARY KEY,
    user_id         BIGINT      NOT NULL REFERENCES app_user (id) ON DELETE CASCADE,
    event_date      DATE        NOT NULL,
    event_type      VARCHAR(10) NOT NULL,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL,
    opened_at       TIMESTAMP WITH TIME ZONE,
    outcome_done_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT ck_trip_plan_event_type CHECK (event_type IN ('SUNRISE', 'SUNSET')),
    CONSTRAINT uq_trip_plan_slot UNIQUE (user_id, event_date, event_type)
);

CREATE TABLE trip_plan_place (
    id           BIGSERIAL PRIMARY KEY,
    trip_plan_id BIGINT NOT NULL REFERENCES trip_plan (id) ON DELETE CASCADE,
    location_id  BIGINT NOT NULL REFERENCES locations (id) ON DELETE CASCADE,
    added_at     TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT uq_trip_plan_place UNIQUE (trip_plan_id, location_id)
);

CREATE INDEX idx_trip_plan_place_location ON trip_plan_place (location_id);
