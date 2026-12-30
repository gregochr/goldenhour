package com.gregochr.goldenhour.integration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V248 against a real Postgres: "Berwick-Upon-Tweed" becomes "Berwick Pier &amp; Lighthouse" with the
 * same id and "Berwick Bridges" is added, and every branch that must change nothing does so. Each test migrates
 * to V247, plants rows as an admin would have, then applies V248. CI-only: there is no Docker on the
 * development machine.
 */
@Testcontainers
class BerwickSplitMigrationTest {

    private static final String PIER = "Berwick Pier & Lighthouse";
    private static final String BRIDGES = "Berwick Bridges";
    private static final String OLD = "Berwick-Upon-Tweed";
    private static final String NT = "Northumberland & Tyneside";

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

    private void migrateTo(String version) {
        Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .locations("classpath:db/migration")
                .target(version)
                .load()
                .migrate();
    }

    private static String quoted(String text) {
        return "'" + text.replace("'", "''") + "'";
    }

    private static List<String> strings(Statement st, String sql) throws SQLException {
        List<String> out = new ArrayList<>();
        try (ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) {
                out.add(rs.getString(1));
            }
        }
        return out;
    }

    private static String one(Statement st, String sql) throws SQLException {
        List<String> rows = strings(st, sql);
        assertThat(rows).hasSize(1);
        return rows.getFirst();
    }

    private static long count(Statement st, String sql) throws SQLException {
        return Long.parseLong(one(st, sql));
    }

    /** Plants a location in the northern region and returns its id. */
    private static long plant(Statement st, String name, double lat, double lon) throws SQLException {
        st.executeUpdate("INSERT INTO locations (name, lat, lon, region_id) VALUES (" + quoted(name) + ", "
                + lat + ", " + lon + ", (SELECT id FROM regions WHERE name = " + quoted(NT) + "))");
        return count(st, "SELECT id FROM locations WHERE name = " + quoted(name));
    }

    /** The town row as production holds it: coastal, tidal, surge parameters, types, events, sub-region. */
    private static long plantBerwick(Statement st, String name) throws SQLException {
        long id = plant(st, name, 55.77, -2.0);
        st.executeUpdate("UPDATE locations SET is_coastal_tidal = TRUE, shore_normal_bearing_degrees = 65, "
                + "effective_fetch_metres = 400000, avg_shelf_depth_metres = 35, grid_lat = 55.76, "
                + "grid_lng = -2.0, bortle_class = 4, elevation_m = 12, "
                + "drive_target_changed_at = '2026-01-01' WHERE id = " + id);
        st.executeUpdate("INSERT INTO location_location_type VALUES (" + id + ", 'SEASCAPE')");
        st.executeUpdate("INSERT INTO location_tide_type (location_id, tide_type) VALUES (" + id + ", 'HIGH')");
        st.executeUpdate("INSERT INTO location_solar_event_type (location_id, solar_event_type) VALUES ("
                + id + ", 'SUNRISE')");
        st.executeUpdate("INSERT INTO location_sub_region (location_id, area_id) SELECT " + id
                + ", id FROM area WHERE name = 'Berwick & Holy Island'");
        return id;
    }

    private static void plantDriveTimes(Statement st, long location) throws SQLException {
        st.executeUpdate("INSERT INTO app_user (username, password, role, enabled, created_at, "
                + "password_change_required, marketing_email_opt_in) "
                + "VALUES ('reader', 'hash', 'PRO_USER', TRUE, now(), FALSE, TRUE)");
        st.executeUpdate("INSERT INTO user_drive_time (user_id, location_id, drive_duration_seconds) "
                + "SELECT id, " + location + ", 3600 FROM app_user WHERE username = 'reader'");
        st.executeUpdate("INSERT INTO region_drive_time (region_id, location_id, drive_duration_seconds) "
                + "SELECT id, " + location + ", 1800 FROM regions WHERE name = " + quoted(NT));
        st.executeUpdate("INSERT INTO user_favourite (user_id, location_id, created_at) SELECT id, " + location
                + ", now() FROM app_user WHERE username = 'reader'");
    }

    /** Every row of the locations and of each child table the script could write, as text. */
    private static String snapshot(Statement st) throws SQLException {
        StringBuilder out = new StringBuilder();
        for (String table : List.of("locations", "location_sub_region", "location_location_type",
                "location_solar_event_type", "location_tide_type", "location_alias", "user_drive_time",
                "region_drive_time")) {
            out.append(table).append('\n');
            strings(st, "SELECT t::text FROM " + table + " t ORDER BY t::text")
                    .forEach(row -> out.append(row).append('\n'));
        }
        return out.toString();
    }

    private static String structure(Statement st, long location) throws SQLException {
        return one(st, "SELECT concat_ws('|', coalesce(coastal_structure, '-'), "
                + "coalesce(structure_faces_deg::text, '-'), coalesce(structure_label, '-')) "
                + "FROM locations WHERE id = " + location);
    }

    private static String aliases(Statement st, long location) throws SQLException {
        return String.join(",", strings(st, "SELECT alias FROM location_alias WHERE location_id = " + location
                + " ORDER BY alias"));
    }

    private static long bridgesCount(Statement st) throws SQLException {
        return count(st, "SELECT count(*) FROM locations WHERE name = " + quoted(BRIDGES));
    }

    @ParameterizedTest
    @ValueSource(strings = {OLD, "berwick-upon-tweed", "Berwick Upon Tweed", "Berwick-on-Tweed", "Berwick"})
    @DisplayName("the town row becomes the pier under the same id, keeping its settings, under each spelling")
    void movesTheExistingRowAndKeepsItsId(String spelling) throws SQLException {
        migrateTo("247");
        long id;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            id = plantBerwick(st, spelling);
            plantDriveTimes(st, id);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT concat_ws('|', name, lat, lon, grid_lat IS NULL, grid_lng IS NULL, "
                    + "is_coastal_tidal, shore_normal_bearing_degrees, effective_fetch_metres, "
                    + "avg_shelf_depth_metres, bortle_class, elevation_m, "
                    + "drive_target_changed_at > '2026-01-02') FROM locations WHERE id = " + id))
                    .isEqualTo(PIER + "|55.7656|-1.9888|t|t|t|65|400000|35|4|12|t");
            assertThat(strings(st, "SELECT tide_type FROM location_tide_type WHERE location_id = " + id))
                    .containsExactly("HIGH");
            assertThat(strings(st, "SELECT solar_event_type FROM location_solar_event_type WHERE location_id = "
                    + id)).containsExactly("SUNRISE");
            assertThat(count(st, "SELECT count(*) FROM location_sub_region WHERE location_id = " + id)).isOne();
            assertThat(count(st, "SELECT count(*) FROM user_favourite WHERE location_id = " + id)).isOne();
            assertThat(count(st, "SELECT count(*) FROM user_drive_time WHERE location_id = " + id)).isZero();
            assertThat(count(st, "SELECT count(*) FROM region_drive_time WHERE location_id = " + id)).isZero();
            assertThat(aliases(st, id)).isEqualTo(spelling);
            assertThat(structure(st, id)).isEqualTo("PIER|45|Berwick Pier");
        }
    }

    @Test
    @DisplayName("the bridges are a new inland-style row: sunrise and sunset, no tide or surge, nothing guessed")
    void addsTheBridges() throws SQLException {
        migrateTo("247");
        try (Connection c = connect(); Statement st = c.createStatement()) {
            long pier = plantBerwick(st, OLD);
            st.executeUpdate("UPDATE locations SET sky_brightness_sqm = 20.5 WHERE id = " + pier);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            long id = count(st, "SELECT id FROM locations WHERE name = " + quoted(BRIDGES));
            assertThat(one(st, "SELECT concat_ws('|', l.lat, l.lon, r.name, l.enabled, l.is_coastal_tidal, "
                    + "l.overlooks_water, l.mist_prone, l.consecutive_failures, "
                    + "num_nulls(l.grid_lat, l.grid_lng, l.elevation_m, "
                    + "l.shore_normal_bearing_degrees, l.effective_fetch_metres, l.avg_shelf_depth_metres, "
                    + "l.drive_point_name, l.tide_lat), l.bortle_class, l.sky_brightness_sqm) "
                    + "FROM locations l JOIN regions r ON r.id = l.region_id "
                    + "WHERE l.id = " + id))
                    .isEqualTo("55.7685|-2.0061|" + NT + "|t|f|f|f|0|8|4|20.5");
            assertThat(strings(st, "SELECT location_type FROM location_location_type WHERE location_id = " + id))
                    .containsExactly("LANDSCAPE");
            assertThat(strings(st, "SELECT solar_event_type FROM location_solar_event_type WHERE location_id = "
                    + id + " ORDER BY 1")).containsExactly("SUNRISE", "SUNSET");
            assertThat(count(st, "SELECT count(*) FROM location_tide_type WHERE location_id = " + id)).isZero();
            assertThat(structure(st, id)).as("the bridges are not a big-seas structure").isEqualTo("-|-|-");
            assertThat(one(st, "SELECT a.name FROM location_sub_region m JOIN area a ON a.id = m.area_id "
                    + "WHERE m.location_id = " + id)).isEqualTo("Berwick & Holy Island");
        }
    }

    @Test
    @DisplayName("a drive point typed by hand is kept, and so are the drive times measured to it")
    void keepsDriveTimesBehindADrivePoint() throws SQLException {
        migrateTo("247");
        long id;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            id = plantBerwick(st, OLD);
            st.executeUpdate("UPDATE locations SET drive_point_name = 'Pier Road', drive_point_lat = 55.766, "
                    + "drive_point_lon = -1.995 WHERE id = " + id);
            plantDriveTimes(st, id);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT concat_ws('|', drive_point_name, drive_target_changed_at > '2026-01-02') "
                    + "FROM locations WHERE id = " + id)).isEqualTo("Pier Road|f");
            assertThat(count(st, "SELECT count(*) FROM user_drive_time WHERE location_id = " + id)).isOne();
            assertThat(count(st, "SELECT count(*) FROM region_drive_time WHERE location_id = " + id)).isOne();
        }
    }

    @Test
    @DisplayName("a switched-off town row gives a switched-off bridges row")
    void bridgesFollowTheEnabledState() throws SQLException {
        migrateTo("247");
        try (Connection c = connect(); Statement st = c.createStatement()) {
            long id = plantBerwick(st, OLD);
            st.executeUpdate("UPDATE locations SET enabled = FALSE WHERE id = " + id);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT concat(enabled) FROM locations WHERE name = " + quoted(BRIDGES))).isEqualTo("f");
        }
    }

    @Test
    @DisplayName("a database with no Berwick is left alone")
    void absentChangesNothing() throws SQLException {
        migrateTo("247");
        String before;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            before = snapshot(st);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(snapshot(st)).isEqualTo(before);
        }
    }

    @Test
    @DisplayName("a row called Berwick far from the town is not moved")
    void aBerwickElsewhereIsNotMoved() throws SQLException {
        assertUnchanged(st -> plant(st, "Berwick", 50.84, 0.15));
    }

    @Test
    @DisplayName("two candidate town rows: nothing changes")
    void twoSourcesChangeNothing() throws SQLException {
        assertUnchanged(st -> {
            plantBerwick(st, OLD);
            plant(st, "Berwick", 55.771, -2.001);
        });
    }

    @Test
    @DisplayName("a pier row beside the town row: nothing changes")
    void pierAndSourceChangeNothing() throws SQLException {
        assertUnchanged(st -> {
            plantBerwick(st, OLD);
            plant(st, "berwick pier & lighthouse", 55.766, -1.99);
        });
    }

    @Test
    @DisplayName("a pier renamed by hand, with no town row, only gains the bridges")
    void handRenamedPierGainsTheBridges() throws SQLException {
        migrateTo("247");
        long id;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            id = plantBerwick(st, PIER);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT concat_ws('|', name, lat, lon, grid_lat) FROM locations WHERE id = " + id))
                    .isEqualTo(PIER + "|55.77|-2|55.76");
            assertThat(structure(st, id)).isEqualTo("PIER|45|Berwick Pier");
            assertThat(count(st, "SELECT count(*) FROM locations WHERE name = " + quoted(BRIDGES))).isOne();
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {OLD, PIER})
    @DisplayName("big-seas values already on the row are never overwritten")
    void keepsBigSeasValuesAlreadySet(String name) throws SQLException {
        migrateTo("247");
        long id;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            id = plantBerwick(st, name);
            st.executeUpdate("UPDATE locations SET coastal_structure = 'BREAKWATER', structure_faces_deg = 20, "
                    + "structure_label = 'North Pier' WHERE id = " + id);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(structure(st, id)).isEqualTo("BREAKWATER|20|North Pier");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {OLD, PIER})
    @DisplayName("a partly filled row gains only the empty big-seas values")
    void fillsOnlyTheEmptyBigSeasValues(String name) throws SQLException {
        migrateTo("247");
        long id;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            id = plantBerwick(st, name);
            st.executeUpdate("UPDATE locations SET structure_faces_deg = 0 WHERE id = " + id);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(structure(st, id)).isEqualTo("PIER|0|Berwick Pier");
        }
    }

    @Test
    @DisplayName("an existing bridges row is left as it is, and the town row still becomes the pier")
    void existingBridgesRowIsUntouched() throws SQLException {
        migrateTo("247");
        long pier;
        long bridges;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            pier = plantBerwick(st, OLD);
            bridges = plant(st, BRIDGES, 55.77, -2.01);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT name FROM locations WHERE id = " + pier)).isEqualTo(PIER);
            assertThat(one(st, "SELECT concat_ws('|', lat, lon) FROM locations WHERE id = " + bridges))
                    .isEqualTo("55.77|-2.01");
            assertThat(count(st, "SELECT count(*) FROM location_location_type WHERE location_id = " + bridges))
                    .isZero();
        }
    }

    @Test
    @DisplayName("running the script a second time changes nothing")
    void secondRunChangesNothing() throws SQLException, IOException {
        migrateTo("247");
        try (Connection c = connect(); Statement st = c.createStatement()) {
            plantBerwick(st, OLD);
        }
        migrateTo("248");
        String sql;
        try (InputStream in = getClass().getResourceAsStream(
                "/db/migration/V248__split_berwick_into_two_spots.sql")) {
            sql = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }

        try (Connection c = connect(); Statement st = c.createStatement()) {
            String before = snapshot(st);
            st.execute(sql);
            assertThat(snapshot(st)).isEqualTo(before);
        }
    }

    @Test
    @DisplayName("a town row with no region is given the northern one, under its older name, with the bridges")
    void regionlessRowTakesTheNorthernRegion() throws SQLException {
        migrateTo("247");
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.executeUpdate("INSERT INTO locations (name, lat, lon) VALUES (" + quoted(OLD) + ", 55.77, -2.0)");
            st.executeUpdate("UPDATE regions SET name = 'Northumberland' WHERE name = " + quoted(NT));
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(strings(st, "SELECT r.name FROM locations l JOIN regions r ON r.id = l.region_id "
                    + "WHERE l.name IN (" + quoted(PIER) + ", " + quoted(BRIDGES) + ")"))
                    .containsExactly("Northumberland", "Northumberland");
        }
    }

    @Test
    @DisplayName("a town row moved to another region keeps it, and the bridges follow it there")
    void bridgesFollowThePiersOwnRegion() throws SQLException {
        migrateTo("247");
        try (Connection c = connect(); Statement st = c.createStatement()) {
            long id = plantBerwick(st, OLD);
            st.executeUpdate("UPDATE locations SET region_id = (SELECT id FROM regions "
                    + "WHERE name = 'The Lake District') WHERE id = " + id);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(strings(st, "SELECT DISTINCT r.name FROM locations l JOIN regions r ON r.id = l.region_id "
                    + "WHERE l.name IN (" + quoted(PIER) + ", " + quoted(BRIDGES) + ")"))
                    .containsExactly("The Lake District");
            assertThat(count(st, "SELECT count(*) FROM location_sub_region m JOIN locations l "
                    + "ON l.id = m.location_id WHERE l.name = " + quoted(BRIDGES))).isZero();
        }
    }

    @Test
    @DisplayName("a renamed sub-region is found through the town row's own membership")
    void renamedSubRegionIsFoundThroughThePier() throws SQLException {
        migrateTo("247");
        try (Connection c = connect(); Statement st = c.createStatement()) {
            plantBerwick(st, OLD);
            st.executeUpdate("UPDATE area SET name = 'North Tip' WHERE name = 'Berwick & Holy Island'");
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT a.name FROM location_sub_region m JOIN area a ON a.id = m.area_id "
                    + "JOIN locations l ON l.id = m.location_id WHERE l.name = " + quoted(BRIDGES)))
                    .isEqualTo("North Tip");
        }
    }

    @Test
    @DisplayName("in a switched-off region the bridges are switched off")
    void switchedOffRegionGivesSwitchedOffBridges() throws SQLException {
        migrateTo("247");
        try (Connection c = connect(); Statement st = c.createStatement()) {
            plantBerwick(st, OLD);
            st.executeUpdate("UPDATE regions SET enabled = FALSE WHERE name = " + quoted(NT));
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT concat(enabled) FROM locations WHERE name = " + quoted(BRIDGES)))
                    .isEqualTo("f");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "INSERT INTO location_alias (location_id, alias) SELECT id, 'berwick upon tweed' FROM locations "
                + "WHERE name = 'Elsewhere'",
        "INSERT INTO area (name) VALUES ('Tweed')",
        "UPDATE locations SET name = 'Berwick upon Tweed!' WHERE name = 'Elsewhere'"
    })
    @DisplayName("the old name is not added as an alias when another alias, area or location holds it")
    void clashingOldNameIsNotAdded(String clash) throws SQLException {
        migrateTo("247");
        long id;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            id = plantBerwick(st, OLD);
            // Far from Berwick, so it is not itself a candidate town row.
            plant(st, "Elsewhere", 54.5, -2.0);
            st.executeUpdate(clash);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT name FROM locations WHERE id = " + id)).isEqualTo(PIER);
            assertThat(aliases(st, id)).isEmpty();
            assertThat(bridgesCount(st)).isOne();
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "INSERT INTO location_alias (location_id, alias) SELECT id, 'berwick bridges' FROM locations "
                + "WHERE name = 'Berwick Pier & Lighthouse' OR name = 'Berwick-Upon-Tweed'",
        "INSERT INTO area (name) VALUES ('Berwick Bridges')",
        "INSERT INTO area_alias (area_id, alias) SELECT id, 'Berwick Bridges' FROM area "
                + "WHERE name = 'Berwick & Holy Island'"
    })
    @DisplayName("the bridges are not added when the app would refuse the name; the pier still moves")
    void bridgesNameClashSkipsTheBridges(String clash) throws SQLException {
        migrateTo("247");
        long id;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            id = plantBerwick(st, OLD);
            st.executeUpdate(clash);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT name FROM locations WHERE id = " + id)).isEqualTo(PIER);
            assertThat(bridgesCount(st)).isZero();
        }
    }

    @Test
    @DisplayName("a pier name already held as an alias elsewhere does not stop the split")
    void pierNameClashStillRenames() throws SQLException {
        migrateTo("247");
        long id;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            id = plantBerwick(st, OLD);
            long other = plant(st, "Elsewhere", 54.5, -2.0);
            st.executeUpdate("INSERT INTO location_alias (location_id, alias) VALUES (" + other + ", "
                    + quoted(PIER) + ")");
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT name FROM locations WHERE id = " + id)).isEqualTo(PIER);
            assertThat(bridgesCount(st)).isOne();
        }
    }

    /** What a test plants between V247 and V248. */
    @FunctionalInterface
    private interface PlantAction {
        void run(Statement st) throws SQLException;
    }

    private void assertUnchanged(PlantAction planting) throws SQLException {
        migrateTo("247");
        String before;
        try (Connection c = connect(); Statement st = c.createStatement()) {
            planting.run(st);
            before = snapshot(st);
        }

        migrateTo("248");

        try (Connection c = connect(); Statement st = c.createStatement()) {
            assertThat(snapshot(st)).isEqualTo(before);
        }
    }
}
