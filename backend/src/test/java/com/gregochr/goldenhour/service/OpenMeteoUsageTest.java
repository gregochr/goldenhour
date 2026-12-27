package com.gregochr.goldenhour.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/**
 * The weighting and the UTC-day rollover of {@link OpenMeteoUsage}.
 */
class OpenMeteoUsageTest {

    private static final double TOLERANCE = 1e-9;

    /** A clock whose instant a test can move; reports the zone it is asked for, like a real one. */
    private static final class MovableClock extends Clock {
        private final AtomicReference<Instant> now;
        private final ZoneId zone;

        MovableClock(Instant start) {
            this(new AtomicReference<>(start), ZoneOffset.UTC);
        }

        private MovableClock(AtomicReference<Instant> now, ZoneId zone) {
            this.now = now;
            this.zone = zone;
        }

        void set(String instant) {
            now.set(Instant.parse(instant));
        }

        @Override
        public ZoneId getZone() {
            return zone;
        }

        @Override
        public Clock withZone(ZoneId newZone) {
            return new MovableClock(now, newZone);
        }

        @Override
        public Instant instant() {
            return now.get();
        }
    }

    @Test
    @DisplayName("24 variables over 7 days weigh 2.4 a coordinate")
    void fullForecastWeighsTwoPointFour() {
        assertThat(OpenMeteoUsage.weight(24, 7)).isCloseTo(2.4, within(TOLERANCE));
    }

    @Test
    @DisplayName("6 variables over 14 days weigh 1")
    void snowWeighsOne() {
        assertThat(OpenMeteoUsage.weight(6, 14)).isEqualTo(1.0);
    }

    @Test
    @DisplayName("22 variables over 8 days weigh 2.2")
    void twentyTwoVariablesOverEightDays() {
        assertThat(OpenMeteoUsage.weight(22, 8)).isCloseTo(2.2, within(TOLERANCE));
    }

    @Test
    @DisplayName("3 variables weigh 1, and so does the elevation API with no variables at all")
    void fewVariablesWeighOne() {
        assertThat(OpenMeteoUsage.weight(3, 7)).isEqualTo(1.0);
        assertThat(OpenMeteoUsage.weight(0, 0)).isEqualTo(1.0);
    }

    @Test
    @DisplayName("more than 14 days scales the weight: 24 variables over 28 days weigh 4.8")
    void longRangeScales() {
        assertThat(OpenMeteoUsage.weight(24, 28)).isCloseTo(4.8, within(TOLERANCE));
    }

    @Test
    @DisplayName("record multiplies the weight by the coordinate count and used() sums the day")
    void recordSumsTheDay() {
        OpenMeteoUsage usage = new OpenMeteoUsage(new MovableClock(Instant.parse("2026-06-15T12:00:00Z")));

        usage.record(20, 24, 7);
        usage.record(5, 6, 14);

        assertThat(usage.used()).isCloseTo(20 * 2.4 + 5, within(TOLERANCE));
    }

    @Test
    @DisplayName("nothing recorded reads zero")
    void freshCounterIsZero() {
        assertThat(new OpenMeteoUsage(new MovableClock(Instant.parse("2026-06-15T12:00:00Z"))).used()).isZero();
    }

    @Test
    @DisplayName("the day rolls over at 00:00:00 UTC, not a second before")
    void rollsOverAtMidnightUtc() {
        MovableClock clock = new MovableClock(Instant.parse("2026-01-10T23:59:59Z"));
        OpenMeteoUsage usage = new OpenMeteoUsage(clock);
        usage.record(10, 3, 7);
        assertThat(usage.used()).isEqualTo(10.0);

        clock.set("2026-01-10T23:59:59.999Z");
        assertThat(usage.used()).isEqualTo(10.0);

        clock.set("2026-01-11T00:00:00Z");
        assertThat(usage.used()).isZero();
        usage.record(2, 3, 7);
        assertThat(usage.used()).isEqualTo(2.0);
    }

    @Test
    @DisplayName("in British Summer Time the counter follows the UTC date, not the UK date")
    void followsUtcNotTheUkDate() {
        // 23:30 UTC on 14 June is 00:30 BST on 15 June: the UK date is already a day ahead.
        MovableClock clock = new MovableClock(Instant.parse("2026-06-14T23:30:00Z"));
        OpenMeteoUsage usage = new OpenMeteoUsage(clock);
        usage.record(7, 3, 7);

        clock.set("2026-06-14T23:59:59Z");
        assertThat(usage.used()).isEqualTo(7.0);

        clock.set("2026-06-15T00:00:00Z");
        assertThat(usage.used()).isZero();
    }

    @Test
    @DisplayName("the day is read in UTC even when the clock itself is zoned elsewhere")
    void zonedClockStillReadsUtc() {
        Clock tokyo = Clock.fixed(Instant.parse("2026-06-14T20:00:00Z"), ZoneId.of("Asia/Tokyo"));
        OpenMeteoUsage usage = new OpenMeteoUsage(tokyo);
        usage.record(3, 3, 7);

        assertThat(usage.used()).isEqualTo(3.0);
    }

    @Test
    @DisplayName("concurrent adds across a rollover lose nothing from the new day and carry nothing over")
    void concurrentAddsAcrossRollover() throws Exception {
        MovableClock clock = new MovableClock(Instant.parse("2026-01-10T23:59:59Z"));
        OpenMeteoUsage usage = new OpenMeteoUsage(clock);
        usage.record(1000, 3, 7);

        int threads = 8;
        int addsPerThread = 500;
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            for (int t = 0; t < threads; t++) {
                pool.submit(() -> {
                    start.await();
                    for (int i = 0; i < addsPerThread; i++) {
                        usage.record(1, 3, 7);
                    }
                    return null;
                });
            }
            clock.set("2026-01-11T00:00:00Z");
            start.countDown();
            pool.shutdown();
            assertThat(pool.awaitTermination(30, TimeUnit.SECONDS)).isTrue();
        } finally {
            pool.shutdownNow();
        }

        assertThat(usage.used()).isEqualTo((double) threads * addsPerThread);
    }

    @Test
    @DisplayName("concurrent adds on one day are all counted")
    void concurrentAddsOnOneDay() throws Exception {
        OpenMeteoUsage usage = new OpenMeteoUsage(new MovableClock(Instant.parse("2026-06-15T12:00:00Z")));
        int threads = 8;
        int addsPerThread = 1000;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            for (int t = 0; t < threads; t++) {
                pool.submit(() -> {
                    for (int i = 0; i < addsPerThread; i++) {
                        usage.record(1, 3, 7);
                    }
                });
            }
            pool.shutdown();
            assertThat(pool.awaitTermination(30, TimeUnit.SECONDS)).isTrue();
        } finally {
            pool.shutdownNow();
        }

        assertThat(usage.used()).isEqualTo((double) threads * addsPerThread);
    }

    @Test
    @DisplayName("logToday reads the counter without changing it")
    void logTodayDoesNotChangeTheCount() {
        OpenMeteoUsage usage = new OpenMeteoUsage(new MovableClock(Instant.parse("2026-06-15T12:00:00Z")));
        usage.record(4, 3, 7);

        usage.logToday();

        assertThat(usage.used()).isEqualTo(4.0);
    }
}
