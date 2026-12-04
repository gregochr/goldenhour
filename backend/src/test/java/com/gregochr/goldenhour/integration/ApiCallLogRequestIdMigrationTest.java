package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.service.JobRunService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V233 against a real Postgres (Flyway runs every migration in {@link IntegrationTestBase}):
 * {@code api_call_log} gains a nullable {@code request_id VARCHAR(100)}, a real {@link JobRunService}
 * writes Anthropic's request ID into it for a failed call, and a call with none leaves it NULL.
 *
 * <p>CI-only: it needs the Postgres Testcontainer, and there is no Docker on the development machine
 * (see CLAUDE.md).
 */
class ApiCallLogRequestIdMigrationTest extends IntegrationTestBase {

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private JobRunService jobRunService;

    @Test
    @DisplayName("V233 adds request_id (varchar 100) to api_call_log, nullable")
    void columnExistsAndIsNullable() {
        List<Map<String, Object>> columns = jdbc.queryForList(
                "SELECT data_type, is_nullable, character_maximum_length FROM information_schema.columns "
                        + "WHERE table_name = 'api_call_log' AND column_name = 'request_id'");

        assertThat(columns).singleElement()
                .satisfies(c -> {
                    assertThat(c).containsEntry("data_type", "character varying")
                            .containsEntry("is_nullable", "YES");
                    assertThat(((Number) c.get("character_maximum_length")).intValue()).isEqualTo(100);
                });
    }

    @Test
    @DisplayName("a failed call written through JobRunService stores the request ID, and one without stores NULL")
    void requestIdIsWritten() {
        JobRunEntity run = jobRunService.startRun(RunType.SCHEDULED_BATCH, false, EvaluationModel.HAIKU);
        jobRunService.logApiCall(run.getId(), ServiceName.ANTHROPIC,
                HttpExchange.post("briefing-gloss", null, 5L, 400, null),
                CallOutcome.failed("boom", "anthropic_400_contract_spend_limit_reached", "req_v233_failed"));
        jobRunService.logApiCall(run.getId(), ServiceName.ANTHROPIC,
                HttpExchange.post("briefing-gloss", null, 5L, null, null),
                CallOutcome.failed("io", "IOException"));

        List<String> stored = jdbc.queryForList(
                "SELECT request_id FROM api_call_log WHERE job_run_id = ? ORDER BY id",
                String.class, run.getId());

        assertThat(stored).containsExactly("req_v233_failed", null);
    }
}
