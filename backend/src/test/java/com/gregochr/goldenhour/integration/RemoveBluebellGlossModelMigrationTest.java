package com.gregochr.goldenhour.integration;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.configuration.FluentConfiguration;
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
 * Proves V254 against a real Postgres 17 engine: it deletes the {@code BLUEBELL_GLOSS} {@code model_selection}
 * row V88 seeded, and leaves every other row, and any {@code job_run} of that type, alone.
 *
 * <p>Flyway stops at V253, the state is seeded and read, then V254 is applied.
 */
@Testcontainers
class RemoveBluebellGlossModelMigrationTest {

    @Container
    @SuppressWarnings("resource")
    private final PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17-alpine")
                    .withDatabaseName("goldenhour_migration_test")
                    .withUsername("test")
                    .withPassword("test");

    private Flyway flywayTo(String targetVersion) {
        FluentConfiguration config = Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .locations("classpath:db/migration");
        if (targetVersion != null) {
            config = config.target(targetVersion);
        }
        return config.load();
    }

    private Connection connect() throws SQLException {
        return DriverManager.getConnection(
                postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
    }

    private static long count(Statement st, String sql) throws SQLException {
        try (ResultSet rs = st.executeQuery(sql)) {
            rs.next();
            return rs.getLong(1);
        }
    }

    @Test
    @DisplayName("V254 deletes only the BLUEBELL_GLOSS model row, keeping job_run history")
    void v254_deletesTheBluebellGlossModelRowOnly() throws SQLException {
        flywayTo("253").migrate();

        long modelRowsBefore;
        try (Connection conn = connect(); Statement st = conn.createStatement()) {
            st.execute("INSERT INTO job_run (run_type, started_at) VALUES ('BLUEBELL_GLOSS', CURRENT_TIMESTAMP)");
            // Positive control: V88 seeded the row.
            assertThat(count(st, "SELECT count(*) FROM model_selection WHERE run_type = 'BLUEBELL_GLOSS'"))
                    .isEqualTo(1);
            modelRowsBefore = count(st, "SELECT count(*) FROM model_selection");
        }

        flywayTo("254").migrate();

        try (Connection conn = connect(); Statement st = conn.createStatement()) {
            assertThat(count(st, "SELECT count(*) FROM model_selection WHERE run_type = 'BLUEBELL_GLOSS'"))
                    .isZero();
            assertThat(count(st, "SELECT count(*) FROM model_selection")).isEqualTo(modelRowsBefore - 1);
            assertThat(count(st, "SELECT count(*) FROM job_run WHERE run_type = 'BLUEBELL_GLOSS'"))
                    .isEqualTo(1);
        }
    }
}
