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
 * Proves V236 against a real Postgres: {@code forecast_run_disposition} gains three nullable INTEGER
 * columns (the low-cloud readings triage used), and a row written before the migration reads null in
 * every one of them.
 *
 * <p>CI-only: it starts its own Testcontainer, like {@code FarSolarCirrusLevelCloudMigrationTest}, and
 * there is no Docker on the development machine (see CLAUDE.md).
 */
@Testcontainers
class DispositionTriageInputsMigrationTest {

    private static final String[] COLUMNS = {"far_solar_low_cloud", "low_cloud", "solar_low_cloud"};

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

    @Test
    @DisplayName("V236 adds three nullable integer columns and a row planted at V235 reads null in all of them")
    void addsNullableColumnsAndLeavesExistingRowsNull() throws SQLException {
        flyway("235").migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.executeUpdate("INSERT INTO forecast_run_disposition "
                    + "(job_run_id, location_name, evaluation_date, event_type, disposition) "
                    + "VALUES (1, 'Migration Test Point', DATE '2026-12-18', 'SUNSET', 'SKIPPED_TRIAGED')");
        }

        flyway("236").migrate();

        try (Connection c = connect(); Statement st = c.createStatement()) {
            try (ResultSet rs = st.executeQuery("SELECT column_name, data_type, is_nullable "
                    + "FROM information_schema.columns WHERE table_name = 'forecast_run_disposition' "
                    + "AND column_name IN ('far_solar_low_cloud', 'low_cloud', 'solar_low_cloud') "
                    + "ORDER BY column_name")) {
                for (String column : COLUMNS) {
                    assertThat(rs.next()).as(column + " exists").isTrue();
                    assertThat(rs.getString("column_name")).isEqualTo(column);
                    assertThat(rs.getString("data_type")).isEqualTo("integer");
                    assertThat(rs.getString("is_nullable")).isEqualTo("YES");
                }
                assertThat(rs.next()).as("no unexpected extra column").isFalse();
            }
            try (ResultSet rs = st.executeQuery("SELECT solar_low_cloud, far_solar_low_cloud, low_cloud "
                    + "FROM forecast_run_disposition")) {
                assertThat(rs.next()).as("the planted row survives").isTrue();
                for (String column : COLUMNS) {
                    assertThat(rs.getObject(column)).as(column).isNull();
                }
                assertThat(rs.next()).isFalse();
            }
        }
    }
}
