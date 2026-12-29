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

/**
 * Proves V250 against a real Postgres: three nullable double columns on {@code locations}, null on existing rows,
 * holding a height and coordinates that compare equal to the position they were read for, with {@code elevation_m}
 * untouched.
 *
 * <p>CI-only: it starts its own Testcontainer, and there is no Docker on the development machine (see CLAUDE.md).
 */
@Testcontainers
class LocationSurfaceHeightMigrationTest {

    @Container
    @SuppressWarnings("resource")
    private final PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17-alpine")
                    .withDatabaseName("goldenhour_migration_test")
                    .withUsername("test")
                    .withPassword("test");

    private Flyway flyway(String target) {
        return Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .locations("classpath:db/migration")
                .target(target)
                .load();
    }

    @Test
    @DisplayName("V250 adds three nullable surface-height columns to existing rows and leaves elevation_m alone")
    void addsSurfaceHeightColumns() throws SQLException {
        flyway("248").migrate();
        try (Connection c = DriverManager.getConnection(
                postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
                Statement st = c.createStatement()) {
            st.executeUpdate("INSERT INTO locations (name, lat, lon) VALUES ('Example Head', 54.4313, -2.9947)");

            flyway("250").migrate();

            try (ResultSet rs = st.executeQuery("SELECT surface_height_m, surface_height_lat, "
                    + "surface_height_lon FROM locations WHERE name = 'Example Head'")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getObject("surface_height_m")).isNull();
                assertThat(rs.getObject("surface_height_lat")).isNull();
                assertThat(rs.getObject("surface_height_lon")).isNull();
            }
            assertThat(st.executeUpdate("UPDATE locations SET surface_height_m = 94.6, surface_height_lat = lat, "
                    + "surface_height_lon = lon WHERE name = 'Example Head'")).isEqualTo(1);
            try (ResultSet rs = st.executeQuery("SELECT surface_height_m, elevation_m FROM locations "
                    + "WHERE surface_height_lat = 54.4313 AND surface_height_lon = -2.9947")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getDouble("surface_height_m")).isEqualTo(94.6);
                assertThat(rs.getObject("elevation_m")).isNull();
            }
        }
    }
}
