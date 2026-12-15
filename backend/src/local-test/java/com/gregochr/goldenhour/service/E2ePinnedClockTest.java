package com.gregochr.goldenhour.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

/** {@link E2ePinnedClock}: reads the pinned instant at the real start, then ticks, keeping the zone and rewind. */
class E2ePinnedClockTest {

    private static final Instant PINNED = Instant.parse("2031-06-15T12:00:00Z");

    @Test
    @DisplayName("a clock pinned to a start in the past reads the pinned instant plus the time elapsed since")
    void readsPinnedInstantPlusElapsed() {
        long realStart = System.currentTimeMillis() - 60_000;

        Clock clock = new E2ePinnedClock().pinnedApplicationClock(PINNED.toString(), realStart);

        Duration sincePin = Duration.between(PINNED, clock.instant());
        assertThat(sincePin).isBetween(Duration.ofSeconds(59), Duration.ofSeconds(75));
        assertThat(clock.millis()).isBetween(PINNED.toEpochMilli() + 59_000, PINNED.toEpochMilli() + 75_000);
    }

    @Test
    @DisplayName("the pinned clock stays on UTC, and a zoned copy stays pinned")
    void keepsZoneAndPinWhenZoned() {
        Clock clock = E2ePinnedClock.pinned(PINNED, Instant.now());

        assertThat(clock.getZone()).isEqualTo(ZoneOffset.UTC);
        Clock london = clock.withZone(ZoneId.of("Europe/London"));
        assertThat(london.getZone()).isEqualTo(ZoneId.of("Europe/London"));
        assertThat(Duration.between(PINNED, london.instant())).isBetween(Duration.ZERO, Duration.ofSeconds(15));
    }
}
