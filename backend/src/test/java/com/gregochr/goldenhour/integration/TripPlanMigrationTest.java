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
 * Proves V246 against a real Postgres: one plan per reader and window, one row per place in a plan, only
 * SUNRISE and SUNSET, and the cascades from the account, the plan and the location. CI-only: there is no Docker
 * on the development machine.
 */
@Testcontainers
class TripPlanMigrationTest {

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

    private void migrate() {
        Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .locations("classpath:db/migration")
                .target("246")
                .load()
                .migrate();
    }

    private static long count(Statement st, String sql) throws SQLException {
        try (ResultSet rs = st.executeQuery(sql)) {
            rs.next();
            return rs.getLong(1);
        }
    }

    private static long plantUser(Statement st, String username) throws SQLException {
        st.executeUpdate("INSERT INTO app_user (username, password, role, enabled, created_at, "
                + "password_change_required, marketing_email_opt_in) "
                + "VALUES ('" + username + "', 'hash', 'PRO_USER', TRUE, now(), FALSE, TRUE)");
        return count(st, "SELECT id FROM app_user WHERE username = '" + username + "'");
    }

    private static long plantLocation(Statement st, String name) throws SQLException {
        st.executeUpdate("INSERT INTO locations (name, lat, lon) VALUES ('" + name + "', 55.0, -1.5)");
        return count(st, "SELECT id FROM locations WHERE name = '" + name + "'");
    }

    private static long plantPlan(Statement st, long user, String date, String type) throws SQLException {
        st.executeUpdate("INSERT INTO trip_plan (user_id, event_date, event_type, created_at) VALUES (" + user
                + ", '" + date + "', '" + type + "', now())");
        return count(st, "SELECT id FROM trip_plan WHERE user_id = " + user + " AND event_date = '" + date
                + "' AND event_type = '" + type + "'");
    }

    private static void plantPlace(Statement st, long plan, long location) throws SQLException {
        st.executeUpdate("INSERT INTO trip_plan_place (trip_plan_id, location_id, added_at) VALUES (" + plan
                + ", " + location + ", now())");
    }

    @Test
    @DisplayName("one plan per reader and window, one row per place, and no other event type")
    void constraints() throws SQLException {
        migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            long first = plantUser(st, "first");
            long second = plantUser(st, "second");
            long place = plantLocation(st, "Example Castle");
            long plan = plantPlan(st, first, "2026-12-28", "SUNRISE");
            plantPlan(st, first, "2026-12-28", "SUNSET");
            plantPlan(st, second, "2026-12-28", "SUNRISE");
            plantPlace(st, plan, place);

            assertThatThrownBy(() -> plantPlan(st, first, "2026-12-28", "SUNRISE"))
                    .hasMessageContaining("uq_trip_plan_slot");
            assertThatThrownBy(() -> plantPlan(st, first, "2026-12-29", "HOURLY"))
                    .hasMessageContaining("ck_trip_plan_event_type");
            assertThatThrownBy(() -> plantPlace(st, plan, place)).hasMessageContaining("uq_trip_plan_place");
            assertThatThrownBy(() -> plantPlace(st, plan, 999_999L)).hasMessageContaining("violates foreign key");
        }
    }

    @Test
    @DisplayName("deleting the account removes its plans and places; deleting a location removes it from plans")
    void cascades() throws SQLException {
        migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            long leaver = plantUser(st, "leaver");
            long stayer = plantUser(st, "stayer");
            long doomed = plantLocation(st, "Example Moor");
            long kept = plantLocation(st, "Example Bay");
            long gone = plantPlan(st, leaver, "2026-12-28", "SUNRISE");
            long stays = plantPlan(st, stayer, "2026-12-28", "SUNRISE");
            plantPlace(st, gone, kept);
            plantPlace(st, stays, doomed);
            plantPlace(st, stays, kept);

            st.executeUpdate("DELETE FROM app_user WHERE id = " + leaver);
            st.executeUpdate("DELETE FROM locations WHERE id = " + doomed);

            assertThat(count(st, "SELECT count(*) FROM trip_plan")).isEqualTo(1);
            assertThat(count(st, "SELECT count(*) FROM trip_plan_place")).isEqualTo(1);
            st.executeUpdate("DELETE FROM trip_plan WHERE id = " + stays);
            assertThat(count(st, "SELECT count(*) FROM trip_plan_place")).isZero();
        }
    }
}
