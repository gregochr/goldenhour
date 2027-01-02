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
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V258 against a real Postgres: {@code forecast_evaluation} gains four nullable columns and
 * {@code forecast_run_disposition} two, and rows written before the migration read null in them; and
 * V259, which adds today's figure to {@code forecast_run_disposition}; V260 and V261, which add the rest.
 *
 * <p>CI-only: it starts its own Testcontainer; there is no Docker on the development machine.
 */
@Testcontainers
class LowCloudBlendRecordMigrationTest {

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

    private static List<String> columns(Statement st, String table) throws SQLException {
        List<String> columns = new ArrayList<>();
        try (ResultSet rs = st.executeQuery("SELECT column_name, data_type, is_nullable "
                + "FROM information_schema.columns WHERE table_name = '" + table + "' "
                + "AND column_name IN ('met_solar_low_cloud', 'blend_solar_low_cloud', "
                + "'blend_far_solar_low_cloud', 'blend_rescue') ORDER BY column_name")) {
            while (rs.next()) {
                columns.add(rs.getString("column_name") + " " + rs.getString("data_type") + " "
                        + rs.getString("is_nullable"));
            }
        }
        return columns;
    }

    @Test
    @DisplayName("V258 adds the nullable blend columns and a row planted at V257 reads null in them")
    void addsNullableColumnsAndLeavesExistingRowsNull() throws SQLException {
        flyway("257").migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.executeUpdate("INSERT INTO forecast_run_disposition "
                    + "(job_run_id, location_name, evaluation_date, event_type, disposition) "
                    + "VALUES (1, 'Migration Test Point', DATE '2027-01-02', 'SUNSET', 'SKIPPED_TRIAGED')");
        }

        flyway("258").migrate();

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(columns(st, "forecast_evaluation")).containsExactly(
                    "blend_far_solar_low_cloud integer YES",
                    "blend_rescue boolean YES",
                    "blend_solar_low_cloud integer YES",
                    "met_solar_low_cloud integer YES");
            assertThat(columns(st, "forecast_run_disposition")).containsExactly(
                    "blend_rescue boolean YES",
                    "blend_solar_low_cloud integer YES");
            try (ResultSet rs = st.executeQuery(
                    "SELECT blend_solar_low_cloud, blend_rescue FROM forecast_run_disposition")) {
                assertThat(rs.next()).as("the planted row survives").isTrue();
                assertThat(rs.getObject("blend_solar_low_cloud")).isNull();
                assertThat(rs.getObject("blend_rescue")).isNull();
                assertThat(rs.next()).isFalse();
            }
        }
    }

    @Test
    @DisplayName("V259 adds a nullable met_solar_low_cloud to the disposition and a V258 row reads null")
    void addsTodaysFigureToTheDisposition() throws SQLException {
        flyway("258").migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.executeUpdate("INSERT INTO forecast_run_disposition "
                    + "(job_run_id, location_name, evaluation_date, event_type, disposition) "
                    + "VALUES (1, 'Migration Test Point', DATE '2027-01-02', 'SUNSET', 'SKIPPED_TRIAGED')");
        }

        flyway("259").migrate();

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(columns(st, "forecast_run_disposition")).containsExactly(
                    "blend_rescue boolean YES",
                    "blend_solar_low_cloud integer YES",
                    "met_solar_low_cloud integer YES");
            try (ResultSet rs = st.executeQuery(
                    "SELECT met_solar_low_cloud FROM forecast_run_disposition")) {
                assertThat(rs.next()).as("the planted row survives").isTrue();
                assertThat(rs.getObject("met_solar_low_cloud")).isNull();
                assertThat(rs.next()).isFalse();
            }
        }
    }

    @Test
    @DisplayName("V260 adds five nullable approach columns to the evaluation and a V259 row reads null")
    void addsApproachColumns() throws SQLException {
        flyway("259").migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.executeUpdate("INSERT INTO locations (name, lat, lon) "
                    + "VALUES ('Migration Test Point', 55.0, -1.5)");
            st.executeUpdate("INSERT INTO forecast_evaluation (location_lat, location_lon, location_id, "
                    + "target_date, target_type, forecast_run_at, days_ahead, blend_solar_low_cloud) "
                    + "SELECT lat, lon, id, DATE '2027-01-02', 'SUNSET', TIMESTAMP '2027-01-01 02:00:00', 1, 40 "
                    + "FROM locations WHERE name = 'Migration Test Point'");
        }

        flyway("260").migrate();

        try (Connection c = connect(); Statement st = c.createStatement()) {
            try (ResultSet rs = st.executeQuery("SELECT column_name, data_type, is_nullable "
                    + "FROM information_schema.columns WHERE table_name = 'forecast_evaluation' "
                    + "AND (column_name LIKE 'blend\\_trend%' OR column_name LIKE 'blend\\_upwind%') "
                    + "ORDER BY column_name")) {
                List<String> added = new ArrayList<>();
                while (rs.next()) {
                    added.add(rs.getString("column_name") + " " + rs.getString("data_type") + " "
                            + rs.getString("is_nullable"));
                }
                assertThat(added).containsExactly(
                        "blend_trend_t1_low_cloud integer YES",
                        "blend_trend_t2_low_cloud integer YES",
                        "blend_trend_t3_low_cloud integer YES",
                        "blend_upwind_event_low_cloud integer YES",
                        "blend_upwind_now_low_cloud integer YES");
            }
            try (ResultSet rs = st.executeQuery("SELECT blend_trend_t1_low_cloud, blend_upwind_now_low_cloud, "
                    + "blend_solar_low_cloud FROM forecast_evaluation")) {
                assertThat(rs.next()).as("the planted row survives").isTrue();
                assertThat(rs.getObject("blend_trend_t1_low_cloud")).isNull();
                assertThat(rs.getObject("blend_upwind_now_low_cloud")).isNull();
                assertThat(rs.getInt("blend_solar_low_cloud")).isEqualTo(40);
                assertThat(rs.next()).isFalse();
            }
        }
    }

    @Test
    @DisplayName("V261 adds the nullable used flags and today's far point, and V260 rows read null in them")
    void addsTheUsedFlag() throws SQLException {
        flyway("260").migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.executeUpdate("INSERT INTO locations (name, lat, lon) "
                    + "VALUES ('Migration Test Point', 55.0, -1.5)");
            st.executeUpdate("INSERT INTO forecast_evaluation (location_lat, location_lon, location_id, "
                    + "target_date, target_type, forecast_run_at, days_ahead, blend_rescue) "
                    + "SELECT lat, lon, id, DATE '2027-01-02', 'SUNSET', TIMESTAMP '2027-01-01 02:00:00', 1, TRUE "
                    + "FROM locations WHERE name = 'Migration Test Point'");
            st.executeUpdate("INSERT INTO forecast_run_disposition "
                    + "(job_run_id, location_name, evaluation_date, event_type, disposition) "
                    + "VALUES (1, 'Migration Test Point', DATE '2027-01-02', 'SUNSET', 'SKIPPED_TRIAGED')");
        }

        flyway("261").migrate();

        try (Connection c = connect(); Statement st = c.createStatement()) {
            try (ResultSet rs = st.executeQuery("SELECT table_name, column_name, data_type, is_nullable "
                    + "FROM information_schema.columns "
                    + "WHERE column_name IN ('blend_used', 'met_far_solar_low_cloud') "
                    + "ORDER BY table_name, column_name")) {
                List<String> added = new ArrayList<>();
                while (rs.next()) {
                    added.add(rs.getString("table_name") + " " + rs.getString("column_name") + " "
                            + rs.getString("data_type") + " " + rs.getString("is_nullable"));
                }
                assertThat(added).containsExactly(
                        "forecast_evaluation blend_used boolean YES",
                        "forecast_evaluation met_far_solar_low_cloud integer YES",
                        "forecast_run_disposition blend_used boolean YES");
            }
            try (ResultSet rs = st.executeQuery("SELECT blend_used, met_far_solar_low_cloud, blend_rescue "
                    + "FROM forecast_evaluation")) {
                assertThat(rs.next()).as("the planted row survives").isTrue();
                assertThat(rs.getObject("blend_used")).isNull();
                assertThat(rs.getObject("met_far_solar_low_cloud")).isNull();
                assertThat(rs.getBoolean("blend_rescue")).isTrue();
                assertThat(rs.next()).isFalse();
            }
            try (ResultSet rs = st.executeQuery("SELECT blend_used FROM forecast_run_disposition")) {
                assertThat(rs.next()).as("the planted row survives").isTrue();
                assertThat(rs.getObject("blend_used")).isNull();
                assertThat(rs.next()).isFalse();
            }
        }
    }
}
