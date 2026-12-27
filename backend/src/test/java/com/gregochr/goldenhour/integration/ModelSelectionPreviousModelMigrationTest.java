package com.gregochr.goldenhour.integration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V241 against a real Postgres: {@code model_selection.previous_model} is added, the two batch rows
 * switched to {@code HAIKU_55_T} on 2026-12-23 are backfilled, and every other row stays null.
 *
 * <p>CI-only: it starts its own Testcontainer, and there is no Docker on the development machine
 * (see CLAUDE.md).
 */
@Testcontainers
class ModelSelectionPreviousModelMigrationTest {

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

    /** Puts one run type's row on a model and timestamp, whether or not an earlier migration seeded it. */
    private void select(String runType, String model, String updatedAt) throws SQLException {
        try (Connection c = connect()) {
            try (PreparedStatement delete = c.prepareStatement("DELETE FROM model_selection WHERE run_type = ?")) {
                delete.setString(1, runType);
                delete.executeUpdate();
            }
            try (PreparedStatement insert = c.prepareStatement(
                    "INSERT INTO model_selection (active_model, run_type, updated_at) VALUES (?, ?, ?)")) {
                insert.setString(1, model);
                insert.setString(2, runType);
                insert.setTimestamp(3, Timestamp.valueOf(LocalDateTime.parse(updatedAt)));
                insert.executeUpdate();
            }
        }
    }

    /** Every row's previous model (null included), keyed by run type. */
    private Map<String, String> previousModels() throws SQLException {
        Map<String, String> out = new HashMap<>();
        try (Connection c = connect(); Statement st = c.createStatement();
                ResultSet rs = st.executeQuery("SELECT run_type, previous_model FROM model_selection")) {
            while (rs.next()) {
                out.put(rs.getString(1), rs.getString(2));
            }
        }
        return out;
    }

    @Test
    @DisplayName("V241 backfills both batch rows switched on 2026-12-23 and no other run type")
    void backfillsBothBatchRows() throws SQLException {
        flyway("240").migrate();
        select("BATCH_NEAR_TERM", "HAIKU_55_T", "2026-12-23T15:58:00");
        select("BATCH_FAR_TERM", "HAIKU_55_T", "2026-12-23T15:58:00");
        select("BRIEFING_GLOSS", "HAIKU_55_T", "2026-12-23T15:58:00");

        flyway("241").migrate();

        Map<String, String> after = previousModels();
        assertThat(after).containsEntry("BATCH_NEAR_TERM", "SONNET_55").containsEntry("BATCH_FAR_TERM", "HAIKU");
        after.remove("BATCH_NEAR_TERM");
        after.remove("BATCH_FAR_TERM");
        assertThat(after).containsKey("BRIEFING_GLOSS").allSatisfy((runType, previous) ->
                assertThat(previous).isNull());
    }

    @ParameterizedTest(name = "{0} updated {1} stays null")
    @CsvSource({
        "SONNET_55,  2026-12-23T15:58:00",
        "HAIKU_55_T, 2026-12-22T23:59:59",
        "HAIKU_55_T, 2026-12-24T00:00:00",
    })
    @DisplayName("V241 leaves null a batch row on another model or switched on another date")
    void guardedRowsStayNull(String model, String updatedAt) throws SQLException {
        flyway("240").migrate();
        select("BATCH_NEAR_TERM", model, updatedAt);
        select("BATCH_FAR_TERM", model, updatedAt);

        flyway("241").migrate();

        assertThat(previousModels())
                .containsEntry("BATCH_NEAR_TERM", null)
                .containsEntry("BATCH_FAR_TERM", null);
    }
}
