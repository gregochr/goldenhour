package com.gregochr.goldenhour.integration;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V213 against a real Postgres (Flyway runs every migration in {@link IntegrationTestBase}): the
 * {@code sky_rating_eval_model_exclusion} opt-out table exists, holds only the rows later migrations seed
 * (V237: {@code HAIKU_55_T}; V238: {@code SONNET_56}), so every other selectable model is scheduled by
 * default, and is keyed by model.
 *
 * <p>CI-only: it needs the Postgres Testcontainer, and there is no Docker on the development machine (see
 * CLAUDE.md), so the migration is proven before merge only by CI's Backend job.
 */
class EvalModelExclusionMigrationTest extends IntegrationTestBase {

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    @DisplayName("the exclusion table exists and holds only the seeded opt-outs")
    void tableExistsWithOnlyTheSeededRows() {
        String regclass = jdbc.queryForObject(
                "SELECT to_regclass('sky_rating_eval_model_exclusion')::text", String.class);
        List<String> rows = jdbc.queryForList(
                "SELECT model FROM sky_rating_eval_model_exclusion ORDER BY model", String.class);

        assertThat(regclass).isEqualTo("sky_rating_eval_model_exclusion");
        assertThat(rows).containsExactly("HAIKU_55_T", "SONNET_56");
    }

    @Test
    @DisplayName("the model is the primary key, so excluding a model twice is refused")
    void modelIsPrimaryKey() {
        jdbc.update("INSERT INTO sky_rating_eval_model_exclusion (model, excluded_at) VALUES (?, now())",
                "SONNET_55");
        try {
            org.assertj.core.api.Assertions.assertThatThrownBy(() -> jdbc.update(
                    "INSERT INTO sky_rating_eval_model_exclusion (model, excluded_at) VALUES (?, now())",
                    "SONNET_55")).isInstanceOf(org.springframework.dao.DuplicateKeyException.class);
        } finally {
            jdbc.update("DELETE FROM sky_rating_eval_model_exclusion WHERE model = ?", "SONNET_55");
        }
    }
}
