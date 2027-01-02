package com.gregochr.goldenhour.integration;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.FlywayException;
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
 * Proves V257 against a real Postgres: it deletes the BLUEBELL type rows and forecast type, leaves the season, every
 * other type and the exposure column alone, and stops with nothing changed rather than lose a place or a row. The
 * column is kept because the previous release still maps it and production validates the schema.
 *
 * <p>CI-only: it starts its own Testcontainer, and there is no Docker on the development machine (see CLAUDE.md).
 */
@Testcontainers
class RemoveBluebellCodeAndDataMigrationTest {

    private static final String TYPED = "location_location_type WHERE location_type = 'BLUEBELL'";
    /** The column exactly as the previous release maps it: V84's nullable {@code VARCHAR(20)}. */
    private static final String COLUMN = "information_schema.columns WHERE table_name = 'locations' "
            + "AND column_name = 'bluebell_exposure' AND data_type = 'character varying' "
            + "AND character_maximum_length = 20 AND is_nullable = 'YES'";
    private static final String EXPOSED = "locations WHERE bluebell_exposure IS NOT NULL";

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

    private long countNow(String fromClause) throws SQLException {
        try (Connection c = connect(); Statement st = c.createStatement()) {
            return count(st, fromClause);
        }
    }

    private void run(String sql) throws SQLException {
        try (Connection c = connect(); Statement st = c.createStatement()) {
            st.execute(sql);
        }
    }

    /** A place of the seeded chain that is typed BLUEBELL. */
    private static final String ONE_PLACE = "(SELECT MIN(location_id) FROM " + TYPED + ")";

    private void assertStops(String message) throws SQLException {
        long typed = countNow(TYPED);
        assertThatThrownBy(() -> flyway("257").migrate())
                .isInstanceOf(FlywayException.class)
                .hasMessageContaining(message);
        assertThat(countNow(TYPED)).as("nothing changed").isEqualTo(typed);
        assertThat(countNow(COLUMN)).isEqualTo(1);
        assertThat(countNow("forecast_type WHERE code = 'BLUEBELL'")).isEqualTo(1);
    }

    @Test
    @DisplayName("the seeded chain: type rows and forecast type go; column, seasons, links and other types stay")
    void removesOnlyTheRetiredPieces() throws SQLException {
        flyway("255").migrate();
        long typed = countNow(TYPED);
        long allTypes = countNow("location_location_type");
        long links = countNow("location_season");
        long exposed = countNow(EXPOSED);
        // An unticked link stays unticked: nothing is re-inserted.
        run("DELETE FROM location_season WHERE location_id = " + ONE_PLACE);

        flyway("257").migrate();

        assertThat(typed).isPositive();
        assertThat(countNow(TYPED)).isZero();
        assertThat(countNow("location_location_type")).isEqualTo(allTypes - typed);
        assertThat(countNow("location_season")).isEqualTo(links - 1);
        assertThat(countNow("season WHERE code = 'bluebells'")).isEqualTo(1);
        assertThat(countNow("forecast_type WHERE code = 'BLUEBELL'")).isZero();
        assertThat(countNow("forecast_type")).isEqualTo(7);
        assertThat(countNow(COLUMN)).isEqualTo(1);
        assertThat(exposed).isPositive();
        assertThat(countNow(EXPOSED)).as("values untouched").isEqualTo(exposed);
    }

    @Test
    @DisplayName("stops, naming the place, when a BLUEBELL place has no type to keep (wildlife does not count)")
    void stopsForAPlaceWithNoOtherType() throws SQLException {
        flyway("255").migrate();
        run("DELETE FROM location_location_type WHERE location_type <> 'BLUEBELL' AND location_id = " + ONE_PLACE);
        run("INSERT INTO location_location_type (location_id, location_type) VALUES (" + ONE_PLACE + ", 'WILDLIFE')");

        assertStops("type first:");
    }

    @Test
    @DisplayName("stops when a forecast_score row still uses the retired forecast type")
    void stopsForAStoredScore() throws SQLException {
        flyway("255").migrate();
        run("INSERT INTO forecast_score (forecast_type_id, location_id, evaluation_date, event_type, score, "
                + "evaluated_at) VALUES (5, " + ONE_PLACE + ", '2026-05-01', 'SUNRISE', 3, CURRENT_TIMESTAMP)");

        assertStops("1 forecast_score rows");
    }

    @Test
    @DisplayName("stops when a job run still uses the retired run type")
    void stopsForAStoredJobRun() throws SQLException {
        flyway("255").migrate();
        run("INSERT INTO job_run (run_type, started_at) VALUES ('BLUEBELL_GLOSS', CURRENT_TIMESTAMP)");

        assertStops("1 job_run rows");
    }
}
