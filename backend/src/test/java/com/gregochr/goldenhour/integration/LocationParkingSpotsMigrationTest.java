package com.gregochr.goldenhour.integration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Proves V247 against a real Postgres: the walk column and its range check, and the parking-spot table's checks,
 * unique positions, four-row cap and cascade.
 *
 * <p>CI-only: it starts its own Testcontainer, and there is no Docker on the development machine (see CLAUDE.md).
 */
@Testcontainers
class LocationParkingSpotsMigrationTest {

    @Container
    @SuppressWarnings("resource")
    private final PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17-alpine")
                    .withDatabaseName("goldenhour_migration_test")
                    .withUsername("test")
                    .withPassword("test");

    private Connection connect() throws SQLException {
        return DriverManager.getConnection(
                postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
    }

    private Flyway flyway(String target) {
        return Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .locations("classpath:db/migration")
                .target(target)
                .load();
    }

    private static String insert(long location, String name, int position) {
        return "INSERT INTO location_parking_spot (location_id, name, latitude, longitude, position) VALUES ("
                + location + ", '" + name + "', 55.0, -1.5, " + position + ")";
    }

    @Test
    @DisplayName("V247 adds the walk with a 0 to 180 check, and spots with unique positions 0 to 3 that cascade")
    void addsWalkAndParkingSpots() throws SQLException {
        flyway("247").migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.executeUpdate("INSERT INTO locations (name, lat, lon) VALUES ('Example Head', 55.0, -1.5)");
            long id;
            try (ResultSet rs = st.executeQuery("SELECT id, drive_point_walk_minutes FROM locations "
                    + "WHERE name = 'Example Head'")) {
                assertThat(rs.next()).isTrue();
                id = rs.getLong("id");
                assertThat(rs.getObject("drive_point_walk_minutes")).isNull();
            }
            st.executeUpdate("UPDATE locations SET drive_point_walk_minutes = 0 WHERE id = " + id);
            st.executeUpdate("UPDATE locations SET drive_point_walk_minutes = 180 WHERE id = " + id);
            assertThatThrownBy(() -> st.executeUpdate(
                    "UPDATE locations SET drive_point_walk_minutes = 181 WHERE id = " + id))
                    .isInstanceOf(SQLException.class).hasMessageContaining("ck_locations_drive_point_walk");

            for (int position = 0; position < 4; position++) {
                st.executeUpdate(insert(id, "Spot " + position, position));
            }
            assertThatThrownBy(() -> st.executeUpdate(insert(id, "Fifth", 4)))
                    .isInstanceOf(SQLException.class).hasMessageContaining("ck_parking_spot_position");
            assertThatThrownBy(() -> st.executeUpdate(insert(id, "Clash", 0)))
                    .isInstanceOf(SQLException.class).hasMessageContaining("uq_parking_spot_position");
            assertThatThrownBy(() -> st.executeUpdate(
                    "UPDATE location_parking_spot SET walk_minutes = -1 WHERE position = 0"))
                    .isInstanceOf(SQLException.class).hasMessageContaining("ck_parking_spot_walk");

            st.executeUpdate("DELETE FROM locations WHERE id = " + id);
            try (ResultSet rs = st.executeQuery("SELECT COUNT(*) FROM location_parking_spot")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getInt(1)).isZero();
            }
        }
    }
}
