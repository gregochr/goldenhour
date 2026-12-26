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
 * Proves V243 against a real Postgres (access-notes-plan A1): the {@code location_access_note} table, one note
 * per location, an existing location required, and the cascade when the location is deleted.
 *
 * <p>CI-only: it starts its own Testcontainer, and there is no Docker on the development machine (see
 * CLAUDE.md), so this test has never been run locally.
 */
@Testcontainers
class LocationAccessNoteMigrationTest {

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
                .target("243")
                .load()
                .migrate();
    }

    private static long count(Statement st, String sql) throws SQLException {
        try (ResultSet rs = st.executeQuery(sql)) {
            rs.next();
            return rs.getLong(1);
        }
    }

    private static long plantLocation(Statement st, String name) throws SQLException {
        st.executeUpdate("INSERT INTO locations (name, lat, lon) VALUES ('" + name + "', 55.0, -1.5)");
        return count(st, "SELECT id FROM locations WHERE name = '" + name + "'");
    }

    private static void plantNote(Statement st, long location) throws SQLException {
        st.executeUpdate("INSERT INTO location_access_note (location_id, parking_text, checked_on, updated_at) "
                + "VALUES (" + location + ", 'Park at Example Farm.', DATE '2027-03-14', now())");
    }

    @Test
    @DisplayName("a location holds at most one note, and a note needs an existing location")
    void oneNotePerExistingLocation() throws SQLException {
        migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            long place = plantLocation(st, "Note Hill");
            plantNote(st, place);

            assertThatThrownBy(() -> plantNote(st, place)).hasMessageContaining("location_access_note_pkey");
            assertThatThrownBy(() -> plantNote(st, 999_999L)).hasMessageContaining("violates foreign key");
            assertThat(count(st, "SELECT count(*) FROM location_access_note")).isEqualTo(1);
        }
    }

    @Test
    @DisplayName("deleting a location removes its note and leaves the others")
    void deletingTheLocationCascades() throws SQLException {
        migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            long gone = plantLocation(st, "Doomed Note Hill");
            long stays = plantLocation(st, "Kept Note Hill");
            plantNote(st, gone);
            plantNote(st, stays);

            st.executeUpdate("DELETE FROM locations WHERE id = " + gone);

            assertThat(count(st, "SELECT count(*) FROM location_access_note")).isEqualTo(1);
            assertThat(count(st, "SELECT location_id FROM location_access_note")).isEqualTo(stays);
        }
    }
}
