package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V240 against a real Postgres (Flyway runs every migration in {@link IntegrationTestBase}):
 * {@code forecast_batch} gains a nullable {@code request_models VARCHAR(100)}, a row saved with models
 * keeps them through a later save, and one without reads null.
 *
 * <p>CI-only: it needs the Postgres Testcontainer (see CLAUDE.md, no Docker on the development machine).
 */
class ForecastBatchRequestModelsMigrationTest extends IntegrationTestBase {

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ForecastBatchRepository repository;

    @Test
    @DisplayName("request_models is a nullable varchar(100)")
    void columnHasTheExpectedShape() {
        assertThat(column("data_type")).isEqualTo("character varying");
        assertThat(column("character_maximum_length")).isEqualTo("100");
        assertThat(column("is_nullable")).isEqualTo("YES");
    }

    @Test
    @DisplayName("the names are written at insert, survive a later save, and are null when none are given")
    void namesRoundTrip() {
        ForecastBatchEntity with = new ForecastBatchEntity("msgbatch_v240_with", BatchType.FORECAST, 2,
                Instant.now().plusSeconds(3600));
        with.setRequestModels(List.of(EvaluationModel.SONNET_55, EvaluationModel.HAIKU_55_T));
        ForecastBatchEntity without = new ForecastBatchEntity("msgbatch_v240_without", BatchType.AURORA, 1,
                Instant.now().plusSeconds(3600));
        ForecastBatchEntity savedWith = repository.save(with);
        ForecastBatchEntity savedWithout = repository.save(without);
        try {
            savedWith.setSucceededCount(2);
            repository.save(savedWith);

            assertThat(repository.findById(savedWith.getId()).orElseThrow().requestedModels())
                    .containsExactly(EvaluationModel.HAIKU_55_T, EvaluationModel.SONNET_55);
            assertThat(repository.findById(savedWithout.getId()).orElseThrow().getRequestModels()).isNull();
        } finally {
            repository.deleteById(savedWith.getId());
            repository.deleteById(savedWithout.getId());
        }
    }

    private String column(String attribute) {
        return jdbc.queryForObject("SELECT " + attribute + "::text FROM information_schema.columns "
                + "WHERE table_name = 'forecast_batch' AND column_name = 'request_models'", String.class);
    }
}
