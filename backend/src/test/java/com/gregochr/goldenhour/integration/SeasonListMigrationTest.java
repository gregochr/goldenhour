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
 * Proves V255 against a real Postgres: the bluebell seed and its links, the MM-dd and order checks, the link's primary
 * key, the cascade from a location and the refusal to delete a season with places.
 *
 * <p>CI-only: it starts its own Testcontainer, and there is no Docker on the development machine (see CLAUDE.md).
 */
@Testcontainers
class SeasonListMigrationTest {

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

    private static int count(Statement st, String fromClause) throws SQLException {
        try (ResultSet rs = st.executeQuery("SELECT COUNT(*) FROM " + fromClause)) {
            rs.next();
            return rs.getInt(1);
        }
    }

    private static String season(String code, String start, String end) {
        return "INSERT INTO season (code, label, icon, start_day, end_day) VALUES ('" + code + "', 'Label', "
                + "'flower', '" + start + "', '" + end + "')";
    }

    @Test
    @DisplayName("V255 seeds bluebells, links every place typed BLUEBELL and only those, and changes no type")
    void seedsBluebellsAndLinks() throws SQLException {
        flyway("253").migrate();
        int bluebellPlaces;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            bluebellPlaces = count(st, "location_location_type WHERE location_type = 'BLUEBELL'");
        }
        assertThat(bluebellPlaces).isPositive();

        flyway("255").migrate();

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(count(st, "season WHERE code = 'bluebells' AND start_day = '04-18' AND end_day = '05-18' "
                    + "AND enabled AND out_on IS NULL AND over_on IS NULL")).isEqualTo(1);
            assertThat(count(st, "season")).isEqualTo(1);
            assertThat(count(st, "location_season ls JOIN location_location_type t "
                    + "ON t.location_id = ls.location_id AND t.location_type = 'BLUEBELL'"))
                    .isEqualTo(bluebellPlaces);
            assertThat(count(st, "location_season")).isEqualTo(bluebellPlaces);
            assertThat(count(st, "location_location_type WHERE location_type = 'BLUEBELL'"))
                    .isEqualTo(bluebellPlaces);
        }
    }

    @Test
    @DisplayName("V255 refuses unreal or backwards days and duplicate codes or links")
    void checksAndKeys() throws SQLException {
        flyway("255").migrate();
        try (Connection c = connect(); Statement st = c.createStatement()) {
            for (String day : new String[] {"02-30", "04-31", "13-01", "00-10", "01-00", "1-1", "ab-cd"}) {
                assertThatThrownBy(() -> st.executeUpdate(season("x", day, "12-31")))
                        .isInstanceOf(SQLException.class).hasMessageContaining("violates check constraint");
                // Constraints are tested in name order, so an unreal end day is named even when it is also early.
                assertThatThrownBy(() -> st.executeUpdate(season("x", "01-01", day)))
                        .isInstanceOf(SQLException.class).hasMessageContaining("ck_season_end_day");
            }
            assertThatThrownBy(() -> st.executeUpdate(season("x", "09-02", "09-01")))
                    .isInstanceOf(SQLException.class).hasMessageContaining("ck_season_order");
            assertThatThrownBy(() -> st.executeUpdate(season("x", "02-30", "02-28")))
                    .isInstanceOf(SQLException.class);
            st.executeUpdate(season("leap", "02-29", "12-31"));
            st.executeUpdate(season("one-day", "04-30", "04-30"));
            assertThatThrownBy(() -> st.executeUpdate(season("bluebells", "04-01", "04-02")))
                    .isInstanceOf(SQLException.class).hasMessageContaining("uq_season_code");

            st.executeUpdate("INSERT INTO locations (name, lat, lon) VALUES ('Example Moor', 55.0, -1.5)");
            st.executeUpdate("UPDATE locations SET known_for = repeat('x', 200) WHERE name = 'Example Moor'");
            assertThatThrownBy(() -> st.executeUpdate(
                    "UPDATE locations SET known_for = repeat('x', 201) WHERE name = 'Example Moor'"))
                    .isInstanceOf(SQLException.class);
            String link = "INSERT INTO location_season (location_id, season_id, note) SELECT l.id, s.id, "
                    + "repeat('n', 90) FROM locations l, season s WHERE l.name = 'Example Moor' AND s.code = 'leap'";
            st.executeUpdate(link);
            assertThatThrownBy(() -> st.executeUpdate(link)).isInstanceOf(SQLException.class);
            assertThatThrownBy(() -> st.executeUpdate("DELETE FROM season WHERE code = 'leap'"))
                    .isInstanceOf(SQLException.class).hasMessageContaining("location_season");

            st.executeUpdate("DELETE FROM locations WHERE name = 'Example Moor'");
            st.executeUpdate("DELETE FROM season WHERE code = 'leap'");
        }
    }
}
