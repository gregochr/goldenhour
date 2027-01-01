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
 * Proves V263 against a real Postgres: it drops {@code locations.bluebell_exposure}, filled in or not, and every
 * location row survives with the rest of its columns unchanged.
 *
 * <p>CI-only: it starts its own Testcontainer, and there is no Docker on the development machine (see CLAUDE.md).
 */
@Testcontainers
class DropBluebellExposureMigrationTest {

    private static final String COLUMN = "information_schema.columns WHERE table_name = 'locations' "
            + "AND column_name = 'bluebell_exposure'";
    /** Every column but the dropped one, as one line per row. */
    private static final String ROWS =
            "SELECT (to_jsonb(l) - 'bluebell_exposure')::text FROM locations l ORDER BY l.id";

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

    private static long count(Statement st, String fromClause) throws SQLException {
        try (ResultSet rs = st.executeQuery("SELECT COUNT(*) FROM " + fromClause)) {
            rs.next();
            return rs.getLong(1);
        }
    }

    private static List<String> rows(Statement st) throws SQLException {
        List<String> rows = new ArrayList<>();
        try (ResultSet rs = st.executeQuery(ROWS)) {
            while (rs.next()) {
                rows.add(rs.getString(1));
            }
        }
        return rows;
    }

    @Test
    @DisplayName("V263 drops the filled-in exposure column and leaves every location otherwise unchanged")
    void dropsTheColumnAndKeepsTheRows() throws SQLException {
        flyway("262").migrate();
        List<String> before;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(count(st, COLUMN)).isEqualTo(1);
            assertThat(count(st, "locations WHERE bluebell_exposure IS NOT NULL")).isPositive();
            before = rows(st);
        }
        assertThat(before).isNotEmpty();

        flyway("263").migrate();

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(count(st, COLUMN)).isZero();
            assertThat(rows(st)).containsExactlyElementsOf(before);
        }
    }
}
