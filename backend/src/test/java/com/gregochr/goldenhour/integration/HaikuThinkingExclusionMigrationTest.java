package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.service.SkyRatingEvalService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;

import javax.sql.DataSource;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V237 against a real Postgres: the eval-only "Haiku 5.5 (thinking)" model is opted out of the
 * weekly Sky-Rating Eval, ticking it (deleting the row) schedules it, and re-running the script over an
 * existing row changes nothing.
 *
 * <p>CI-only: it needs the Postgres Testcontainer (see CLAUDE.md, no Docker on the development machine).
 */
class HaikuThinkingExclusionMigrationTest extends IntegrationTestBase {

    private static final String SCRIPT =
            "db/migration/V237__exclude_haiku_55_thinking_from_weekly_eval.sql";

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private SkyRatingEvalService skyRatingEvalService;

    @Test
    @DisplayName("HAIKU_55_T is excluded from the weekly eval and V238's SONNET_56 is the only other")
    void onlyTheThinkingModelIsUnscheduled() {
        assertThat(skyRatingEvalService.scheduledModels())
                .containsExactlyElementsOf(EvaluationModel.selectable().stream()
                        .filter(m -> m != EvaluationModel.HAIKU_55_T && m != EvaluationModel.SONNET_56).toList());
    }

    @Test
    @DisplayName("ticking it schedules it, and the script is a no-op over an existing row")
    void tickSchedulesAndScriptIsIdempotent() {
        String excludedAt = excludedAt();
        runScript();
        assertThat(excludedAt()).isEqualTo(excludedAt);

        try {
            skyRatingEvalService.setScheduled(EvaluationModel.HAIKU_55_T, true);
            assertThat(skyRatingEvalService.scheduledModels()).contains(EvaluationModel.HAIKU_55_T);
        } finally {
            runScript();
        }
        assertThat(skyRatingEvalService.scheduledModels()).doesNotContain(EvaluationModel.HAIKU_55_T);
    }

    private String excludedAt() {
        return jdbc.queryForObject(
                "SELECT excluded_at::text FROM sky_rating_eval_model_exclusion WHERE model = 'HAIKU_55_T'",
                String.class);
    }

    private void runScript() {
        new ResourceDatabasePopulator(new ClassPathResource(SCRIPT)).execute(dataSource);
    }
}
