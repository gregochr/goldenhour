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
 * Proves V238 against a real Postgres: Sonnet 5.6 is opted out of the
 * weekly Sky-Rating Eval, ticking it (deleting the row) schedules it, and re-running the script over an
 * existing row changes nothing.
 *
 * <p>CI-only: it needs the Postgres Testcontainer (see CLAUDE.md, no Docker on the development machine).
 */
class Sonnet56ExclusionMigrationTest extends IntegrationTestBase {

    private static final String SCRIPT =
            "db/migration/V238__exclude_sonnet_56_from_weekly_eval.sql";

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private DataSource dataSource;

    @Autowired
    private SkyRatingEvalService skyRatingEvalService;

    @Test
    @DisplayName("SONNET_56 is excluded from the weekly eval and V237's HAIKU_55_T is the only other")
    void sonnet56IsUnscheduled() {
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
            skyRatingEvalService.setScheduled(EvaluationModel.SONNET_56, true);
            assertThat(skyRatingEvalService.scheduledModels()).contains(EvaluationModel.SONNET_56);
        } finally {
            runScript();
        }
        assertThat(skyRatingEvalService.scheduledModels()).doesNotContain(EvaluationModel.SONNET_56);
    }

    private String excludedAt() {
        return jdbc.queryForObject(
                "SELECT excluded_at::text FROM sky_rating_eval_model_exclusion WHERE model = 'SONNET_56'",
                String.class);
    }

    private void runScript() {
        new ResourceDatabasePopulator(new ClassPathResource(SCRIPT)).execute(dataSource);
    }
}
