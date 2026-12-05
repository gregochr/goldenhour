package com.gregochr.goldenhour.service.batch;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link ForecastBatchSubmissionOutcome}'s factories and the pre-fetch abort it can carry.
 */
class ForecastBatchSubmissionOutcomeTest {

    private static final BatchSubmissionSummary SUMMARY = new BatchSubmissionSummary(0, 0, List.of());
    private static final WeatherPrefetchReport ABORT =
            new WeatherPrefetchReport(List.of(), 3, 0, "0/3 locations returned");

    @Test
    @DisplayName("dropped() was not submitted and carries no summary and no abort")
    void dropped_carriesNothing() {
        ForecastBatchSubmissionOutcome outcome = ForecastBatchSubmissionOutcome.dropped();

        assertThat(outcome.submitted()).isFalse();
        assertThat(outcome.summary()).isNull();
        assertThat(outcome.prefetchAbort()).isNull();
    }

    @Test
    @DisplayName("ran(summary) was submitted with no abort")
    void ran_hasNoAbort() {
        ForecastBatchSubmissionOutcome outcome = ForecastBatchSubmissionOutcome.ran(SUMMARY);

        assertThat(outcome.submitted()).isTrue();
        assertThat(outcome.summary()).isSameAs(SUMMARY);
        assertThat(outcome.prefetchAbort()).isNull();
    }

    @Test
    @DisplayName("ran(summary, abort) carries the aborted pre-fetch report")
    void ranWithAbort_carriesTheReport() {
        ForecastBatchSubmissionOutcome outcome = ForecastBatchSubmissionOutcome.ran(SUMMARY, ABORT);

        assertThat(outcome.submitted()).isTrue();
        assertThat(outcome.prefetchAbort()).isSameAs(ABORT);
    }

    @Test
    @DisplayName("the two-argument constructor leaves the abort null")
    void twoArgConstructor_hasNoAbort() {
        assertThat(new ForecastBatchSubmissionOutcome(true, null).prefetchAbort()).isNull();
    }
}
