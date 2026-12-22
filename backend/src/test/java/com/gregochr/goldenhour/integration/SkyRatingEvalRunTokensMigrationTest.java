package com.gregochr.goldenhour.integration;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V239 against a real Postgres (Flyway runs every migration in {@link IntegrationTestBase}):
 * {@code sky_rating_eval_run} gains a nullable {@code prompt_tokens} and {@code billed_attempts}, a row
 * written without them (every row before V239) reads null, never zero, and a row with both keeps them.
 *
 * <p>CI-only: it needs the Postgres Testcontainer (see CLAUDE.md, no Docker on the development machine).
 */
class SkyRatingEvalRunTokensMigrationTest extends IntegrationTestBase {

    private static final String INSERT_RUN = "INSERT INTO sky_rating_eval_run (run_timestamp, started_at, model, "
            + "runs_per_fixture, trigger_source, status, git_commit_hash";

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    @DisplayName("prompt_tokens is a nullable bigint and billed_attempts a nullable integer")
    void columnsHaveTheExpectedShape() {
        assertThat(column("prompt_tokens", "data_type")).isEqualTo("bigint");
        assertThat(column("billed_attempts", "data_type")).isEqualTo("integer");
        assertThat(column("prompt_tokens", "is_nullable")).isEqualTo("YES");
        assertThat(column("billed_attempts", "is_nullable")).isEqualTo("YES");
    }

    @Test
    @DisplayName("a run inserted without the new columns reads null, and one with them keeps them")
    void insertWithAndWithoutTheColumns() {
        jdbc.update(INSERT_RUN + ") VALUES (now(), now(), 'SONNET', 1, 'MANUAL', 'COMPLETED', 'v238-historic')");
        jdbc.update(INSERT_RUN + ", prompt_tokens, billed_attempts) VALUES (now(), now(), 'SONNET', 1, "
                + "'MANUAL', 'COMPLETED', 'v239-measured', 123456, 80)");
        try {
            assertThat(read("prompt_tokens", "v238-historic")).isNull();
            assertThat(read("billed_attempts", "v238-historic")).isNull();
            assertThat(read("prompt_tokens", "v239-measured")).isEqualTo(123456L);
            assertThat(read("billed_attempts", "v239-measured")).isEqualTo(80L);
        } finally {
            jdbc.update("DELETE FROM sky_rating_eval_run WHERE git_commit_hash IN ('v238-historic', 'v239-measured')");
        }
    }

    private Long read(String column, String hash) {
        return jdbc.queryForObject("SELECT " + column + " FROM sky_rating_eval_run WHERE git_commit_hash = ?",
                Long.class, hash);
    }

    private String column(String name, String attribute) {
        return jdbc.queryForObject("SELECT " + attribute + " FROM information_schema.columns "
                + "WHERE table_name = 'sky_rating_eval_run' AND column_name = ?", String.class, name);
    }
}
