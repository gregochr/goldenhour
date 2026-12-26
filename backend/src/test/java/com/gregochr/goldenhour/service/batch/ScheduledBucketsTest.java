package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** The parts of {@link ScheduledBuckets} the submission service never reaches. */
class ScheduledBucketsTest {

    private static final LocalDate DATE = LocalDate.of(2026, 4, 14);

    private static EvaluationTask.Forecast task() {
        LocationEntity location = new LocationEntity();
        location.setId(1L);
        location.setName("Place 1");
        return new EvaluationTask.Forecast(location, DATE, TargetType.SUNRISE, EvaluationModel.HAIKU,
                com.gregochr.goldenhour.TestAtmosphericData.builder().locationName("Place 1")
                        .solarEventTime(DATE.atTime(5, 30)).targetType(TargetType.SUNRISE).build());
    }

    @Test
    @DisplayName("a label no bucket carries is refused, naming it")
    void unknownLabelRefused() {
        List<ScheduledBuckets.LabeledBucket> buckets =
                List.of(new ScheduledBuckets.LabeledBucket("bluebell", List.of(task()), false));

        assertThatThrownBy(() -> ScheduledBuckets.indexOfLabel(buckets, "woodland"))
                .isExactlyInstanceOf(IllegalStateException.class)
                .hasMessage("Bucket label \"woodland\" not found among submitted buckets — "
                        + "persistOnOrphan was given a label buildNonEmptyBuckets did not build");
    }

    @Test
    @DisplayName("a breakdown with no handle at all reads as not submitted")
    void nullHandleIsNotSubmitted() {
        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                org.slf4j.LoggerFactory.getLogger(ScheduledBatchEvaluationService.class);
        var appender = new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();
        appender.start();
        logger.addAppender(appender);
        try {
            new ScheduledBuckets(Clock.fixed(Instant.parse("2026-04-14T12:00:00Z"), ZoneOffset.UTC))
                    .logBatchBreakdown(List.of(task()), "bluebell", null);
        } finally {
            logger.detachAppender(appender);
        }

        assertThat(appender.list).singleElement()
                .satisfies(event -> assertThat(event.getFormattedMessage())
                        .startsWith("[BATCH DIAG] NOT submitted 1 bluebell requests"));
    }
}
