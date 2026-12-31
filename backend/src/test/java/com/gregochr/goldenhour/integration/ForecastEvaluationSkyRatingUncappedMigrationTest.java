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
 * Proves V252 against a real Postgres: a nullable integer {@code forecast_evaluation.sky_rating_uncapped},
 * null on existing rows.
 *
 * <p>CI-only: it starts its own Testcontainer, and there is no Docker on the development machine (see CLAUDE.md).
 */
@Testcontainers
class ForecastEvaluationSkyRatingUncappedMigrationTest {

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
    @DisplayName("V252 adds a nullable sky_rating_uncapped, null on existing rows")
    void addsSkyRatingUncapped() throws SQLException {
        flyway("251").migrate();
        try (Connection c = DriverManager.getConnection(
                postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
                Statement st = c.createStatement()) {
            st.executeUpdate("INSERT INTO locations (name, lat, lon) VALUES ('Example Head', 54.4313, -2.9947)");
            st.executeUpdate("INSERT INTO forecast_evaluation (location_lat, location_lon, location_id, "
                    + "target_date, target_type, forecast_run_at, days_ahead) "
                    + "SELECT lat, lon, id, DATE '2027-01-01', 'SUNRISE', TIMESTAMP '2026-12-31 05:14:00', 1 "
                    + "FROM locations WHERE name = 'Example Head'");

            flyway("252").migrate();

            try (ResultSet rs = st.executeQuery("SELECT sky_rating_uncapped FROM forecast_evaluation")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getObject("sky_rating_uncapped")).isNull();
            }
            assertThat(st.executeUpdate("UPDATE forecast_evaluation SET sky_rating_uncapped = 4")).isEqualTo(1);
            try (ResultSet rs = st.executeQuery("SELECT sky_rating_uncapped FROM forecast_evaluation")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getInt("sky_rating_uncapped")).isEqualTo(4);
            }
        }
    }
}
