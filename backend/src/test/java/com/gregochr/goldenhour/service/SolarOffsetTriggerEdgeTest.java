package com.gregochr.goldenhour.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.gregochr.goldenhour.entity.SolarEvent;
import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.scheduling.TriggerContext;

/**
 * Last-resort edges of {@link SolarOffsetTrigger}: a stored cron that can never fire, and a last scheduled
 * execution too far out for the UK calendar to represent.
 */
class SolarOffsetTriggerEdgeTest {

    private static final Instant NOW = Instant.parse("2026-06-01T12:00:00Z");

    private static TriggerContext context(Instant now, Instant lastScheduled) {
        Clock clock = Clock.fixed(now, ZoneOffset.UTC);
        return new TriggerContext() {
            @Override
            public Clock getClock() {
                return clock;
            }

            @Override
            public Instant lastScheduledExecution() {
                return lastScheduled;
            }

            @Override
            public Instant lastActualExecution() {
                return lastScheduled;
            }

            @Override
            public Instant lastCompletion() {
                return lastScheduled;
            }
        };
    }

    @Test
    @DisplayName("an unusable solar day with a stored cron that never fires falls back a fixed 24 hours")
    void nextAfter_cronNeverFires_fallsBackToLastResort() {
        // 31 February never occurs, so the parsed cron has no next time.
        SolarOffsetTrigger trigger = new SolarOffsetTrigger("job", SolarEvent.SUNRISE, 60, "0 0 0 31 2 *",
                (event, date) -> null);

        SolarOffsetTrigger.Next next = trigger.nextAfter(NOW, null);

        assertThat(next.fallback()).isTrue();
        assertThat(next.instant()).isEqualTo(NOW.plus(Duration.ofHours(SolarOffsetTrigger.LAST_RESORT_HOURS)));
        assertThat(next.fallbackReason())
                .isEqualTo("the solar calculation returned no time; and no stored cron could supply a time");
    }

    @Test
    @DisplayName("a last scheduled execution beyond the UK calendar's range cannot be turned into a day")
    void nextExecution_lastExecutionOutOfCalendarRange_throws() {
        SolarOffsetTrigger trigger = new SolarOffsetTrigger("job", SolarEvent.SUNRISE, 60, "0 0 1 * * *",
                (event, date) -> null);

        // Instant.MAX is later than now, so it becomes the threshold; no UK civil date exists for it, and
        // the last-resort handler needs the same date, so the failure reaches the caller.
        assertThatThrownBy(() -> trigger.nextExecution(context(NOW, Instant.MAX)))
                .isInstanceOf(DateTimeException.class);
    }

    @Test
    @DisplayName("each unusable day says why, and keeps the event instant when one was read")
    void unusableDays_carryTheirReasonAndEventInstant() {
        LocalDate day = LocalDate.of(2026, 1, 15);
        SolarOffsetTrigger.Fire threw = trigger(SolarEvent.SUNRISE, 0, (event, date) -> {
            throw new IllegalStateException("boom");
        }).fireFor(day);
        SolarOffsetTrigger.Fire none = trigger(SolarEvent.SUNRISE, 0, (event, date) -> null).fireFor(day);
        SolarOffsetTrigger.Fire sentinel = trigger(SolarEvent.SUNRISE, 0,
                (event, date) -> date.atStartOfDay()).fireFor(day);
        SolarOffsetTrigger.Fire late = trigger(SolarEvent.SUNRISE, 0,
                (event, date) -> date.atTime(9, 45)).fireFor(day);
        SolarOffsetTrigger.Fire clampedSunset = trigger(SolarEvent.SUNSET, 0,
                (event, date) -> date.atTime(0, 1)).fireFor(day);

        assertThat(threw).isEqualTo(new SolarOffsetTrigger.Fire(day, null, null, false,
                "the solar calculation threw IllegalStateException"));
        assertThat(none).isEqualTo(new SolarOffsetTrigger.Fire(day, null, null, false,
                "the solar calculation returned no time"));
        assertThat(sentinel).isEqualTo(new SolarOffsetTrigger.Fire(day, Instant.parse("2026-01-15T00:00:00Z"),
                null, false, "the event does not occur on this date (the calculator returned its midnight "
                        + "sentinel)"));
        assertThat(late).isEqualTo(new SolarOffsetTrigger.Fire(day, Instant.parse("2026-01-15T09:45:00Z"),
                null, false, "the fire time 09:45 UK is outside the sane range 00:05-06:00 for a sunrise"));
        assertThat(clampedSunset).isEqualTo(new SolarOffsetTrigger.Fire(day,
                Instant.parse("2026-01-15T00:01:00Z"), null, false,
                "the fire time 00:05 UK is outside the sane range 10:00-20:00 for a sunset"));
    }

    @Test
    @DisplayName("a fire that lands exactly on 00:05 UK was not clamped")
    void fireExactlyAtTheEarliestTime_isNotClamped() {
        LocalDate day = LocalDate.of(2026, 1, 15);

        SolarOffsetTrigger.Fire fire = trigger(SolarEvent.SUNRISE, 240,
                (event, date) -> date.atTime(4, 5)).fireFor(day);

        assertThat(fire.fire()).isEqualTo(Instant.parse("2026-01-15T00:05:00Z"));
        assertThat(fire.clamped()).isFalse();
    }

    private static SolarOffsetTrigger trigger(SolarEvent event, int offset, SolarOffsetTrigger.EventSource source) {
        return new SolarOffsetTrigger("job", event, offset, "0 0 1 * * *", source);
    }
}
