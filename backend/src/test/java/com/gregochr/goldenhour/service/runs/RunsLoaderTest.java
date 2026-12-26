package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.model.runs.NoteTone;
import com.gregochr.goldenhour.model.runs.RunDeepKind;
import com.gregochr.goldenhour.model.runs.RunDeepStatus;
import com.gregochr.goldenhour.model.runs.RunDeepType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/**
 * Tests for the sky eval rows {@link RunsLoader} builds: the status, note and tone of each stored state, the
 * duration, and the cost that is unknown until the run is finished.
 */
@DataJpaTest
@Import({RunsLoader.class, CycleFactsLoader.class, RunFxLoader.class, RunsLoaderTest.ClockConfig.class})
class RunsLoaderTest {

    /** Monday 2 November 2026, noon UTC. */
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 11, 2, 12, 0);

    private static final Instant FROM = Instant.parse("2026-10-01T00:00:00Z");
    private static final Instant TO = Instant.parse("2026-11-03T00:00:00Z");

    @TestConfiguration
    static class ClockConfig {
        @Bean
        Clock clock() {
            return Clock.fixed(NOW.toInstant(ZoneOffset.UTC), ZoneOffset.UTC);
        }
    }

    @Autowired
    private RunsLoader loader;

    @Autowired
    private TestEntityManager em;

    private static SkyRatingEvalRunEntity.SkyRatingEvalRunEntityBuilder eval(LocalDateTime started,
            SkyRatingEvalStatus status) {
        return SkyRatingEvalRunEntity.builder().runTimestamp(started).startedAt(started).status(status)
                .model(EvaluationModel.HAIKU).runsPerFixture(1).costMicroDollars(2_000_000L)
                .triggerSource(SkyRatingEvalTrigger.MANUAL);
    }

    /** A row as finalise leaves it: ended, with its duration stored. */
    private static SkyRatingEvalRunEntity.SkyRatingEvalRunEntityBuilder finalised(LocalDateTime started,
            SkyRatingEvalStatus status) {
        return eval(started, status).completedAt(started.plusSeconds(90)).durationMs(90_999L);
    }

    /** A row as it is created and stays until finalised: no end, no cost. */
    private static SkyRatingEvalRunEntity.SkyRatingEvalRunEntityBuilder open(LocalDateTime started) {
        return eval(started, SkyRatingEvalStatus.RUNNING).costMicroDollars(0L);
    }

    private DeepRun only(SkyRatingEvalRunEntity.SkyRatingEvalRunEntityBuilder builder) {
        em.persist(builder.build());
        em.flush();
        em.clear();
        List<DeepRun> rows = loader.load(FROM, TO).rows();
        assertThat(rows).hasSize(1);
        return rows.get(0);
    }

    @Test
    @DisplayName("a completed eval is DONE with no note, priced at the fallback rate, timed by its stored duration")
    void completed() {
        DeepRun row = only(finalised(NOW.minusHours(2), SkyRatingEvalStatus.COMPLETED));

        assertThat(row.id()).startsWith("eval-");
        assertThat(row.kind()).isEqualTo(RunDeepKind.SKY_EVAL);
        assertThat(row.type()).isEqualTo(RunDeepType.SKY_EVAL);
        assertThat(row.name()).isEqualTo("Sky eval");
        assertThat(row.subline()).isEqualTo("Manual · HAIKU");
        assertThat(row.status()).isEqualTo(RunDeepStatus.DONE);
        assertThat(row.note()).isNull();
        assertThat(row.tone()).isNull();
        assertThat(row.durationSeconds()).isEqualTo(90L);
        assertThat(row.endedAt()).isEqualTo(NOW.minusHours(2).plusSeconds(90).toInstant(ZoneOffset.UTC));
        assertThat(row.costMicro()).isEqualTo(2_000_000L);
        assertThat(row.costComplete()).isTrue();
        assertThat(row.costGbp()).isCloseTo(2 * RunFx.FALLBACK_GBP_PER_USD, within(1e-9));
        assertThat(row.manual()).isTrue();
    }

    @Test
    @DisplayName("odd guard row: with no stored duration the gap between start and end is used; a scheduled run "
            + "is not manual")
    void oddRowWithoutStoredDurationIsTimedByStartAndEnd() {
        DeepRun row = only(eval(NOW.minusHours(2), SkyRatingEvalStatus.COMPLETED)
                .completedAt(NOW.minusHours(2).plusSeconds(75)).triggerSource(SkyRatingEvalTrigger.SCHEDULED));

        assertThat(row.durationSeconds()).isEqualTo(75L);
        assertThat(row.subline()).isEqualTo("Scheduled · HAIKU");
        assertThat(row.manual()).isFalse();
    }

    @Test
    @DisplayName("a failed eval shows its error on one line, cut to 120 characters with an ellipsis")
    void failedWithLongError() {
        DeepRun row = only(finalised(NOW.minusHours(2), SkyRatingEvalStatus.FAILED)
                .errorMessage("  boom\n\n" + "x".repeat(200) + "  "));

        assertThat(row.status()).isEqualTo(RunDeepStatus.FAILED);
        assertThat(row.note()).isEqualTo("boom " + "x".repeat(114) + "…");
        assertThat(row.tone()).isEqualTo(NoteTone.ERROR);
        assertThat(row.durationSeconds()).isEqualTo(90L);
        assertThat(row.costMicro()).isEqualTo(2_000_000L);
    }

    @Test
    @DisplayName("a failed eval with a blank error just says Failed")
    void failedWithBlankError() {
        DeepRun row = only(finalised(NOW.minusHours(2), SkyRatingEvalStatus.FAILED).errorMessage("   "));

        assertThat(row.note()).isEqualTo("Failed");
        assertThat(row.tone()).isEqualTo(NoteTone.ERROR);
    }

    @Test
    @DisplayName("a failed eval with no error just says Failed")
    void failedWithNoError() {
        DeepRun row = only(finalised(NOW.minusHours(2), SkyRatingEvalStatus.FAILED));

        assertThat(row.note()).isEqualTo("Failed");
    }

    @Test
    @DisplayName("an open eval one second inside the ceiling is running, with no cost and no note")
    void runningJustInsideCeiling() {
        DeepRun row = only(open(NOW.minus(RunClassifier.BATCH_STALE_CEILING).plusSeconds(1)));

        assertThat(row.status()).isEqualTo(RunDeepStatus.RUNNING);
        assertThat(row.note()).isNull();
        assertThat(row.tone()).isNull();
        assertThat(row.costMicro()).isNull();
        assertThat(row.costComplete()).isFalse();
        assertThat(row.costGbp()).isZero();
    }

    @Test
    @DisplayName("an open eval exactly at the ceiling did not finish")
    void staleAtCeiling() {
        DeepRun row = only(open(NOW.minus(RunClassifier.BATCH_STALE_CEILING)));

        assertThat(row.status()).isEqualTo(RunDeepStatus.FAILED);
        assertThat(row.note()).isEqualTo("Did not finish");
        assertThat(row.tone()).isEqualTo(NoteTone.ERROR);
        assertThat(row.costMicro()).isZero();
        assertThat(row.costComplete()).isTrue();
    }

    @Test
    @DisplayName("a completed eval older than the stale ceiling is still DONE, not a run that did not finish")
    void completedOlderThanTheCeiling() {
        DeepRun row = only(finalised(NOW.minusHours(27), SkyRatingEvalStatus.COMPLETED));

        assertThat(row.status()).isEqualTo(RunDeepStatus.DONE);
        assertThat(row.note()).isNull();
    }
}
