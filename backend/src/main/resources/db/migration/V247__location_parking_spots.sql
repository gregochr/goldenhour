-- V247: the walk from a location's drive point, and other places to park (docs/engineering/parking-spots-plan.md S1).
--
-- locations.drive_point_walk_minutes is how long the walk from the main car park is. It only means something beside a
-- drive point; the service enforces that, as it enforces V221's all-or-none rule. The database checks only the range.
-- Written only by LocationRepository.updateDrivePoint and the insert (updatable = false on the entity).
ALTER TABLE locations ADD COLUMN drive_point_walk_minutes INTEGER
    CONSTRAINT ck_locations_drive_point_walk CHECK (drive_point_walk_minutes BETWEEN 0 AND 180);

-- Other places to park, at most four per location (position 0 to 3, unique). The service rewrites a changed list as a
-- delete and a re-insert, so positions are never moved in place. Cascades with the location; there is no delete
-- endpoint, so the cascade covers manual SQL.
CREATE TABLE location_parking_spot (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    location_id   BIGINT           NOT NULL REFERENCES locations (id) ON DELETE CASCADE,
    name          VARCHAR(120)     NOT NULL,
    latitude      DOUBLE PRECISION NOT NULL,
    longitude     DOUBLE PRECISION NOT NULL,
    when_to_use   VARCHAR(80),
    walk_minutes  INTEGER          CONSTRAINT ck_parking_spot_walk CHECK (walk_minutes BETWEEN 0 AND 180),
    position      INTEGER          NOT NULL CONSTRAINT ck_parking_spot_position CHECK (position BETWEEN 0 AND 3),
    CONSTRAINT uq_parking_spot_position UNIQUE (location_id, position)
);
