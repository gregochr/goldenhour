package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.RewindAwareClock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;
import org.springframework.context.annotation.Profile;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

/**
 * The E2E smoke suite's pinned application {@link Clock}: it answers as if the run started at one fixed instant
 * (a midday UK time chosen by the Playwright config) and then ticks forward in real time.
 *
 * <p>Why: the seeded fixture is dated relative to the application clock's UK "today" at boot, and the browser
 * reads its own "today". A run that started shortly before UK midnight straddled it, and the two disagreed
 * (the Dec 2026 failure on PR #2164). Both sides now start from the same instant, so a ten minute run cannot
 * reach midnight whatever time CI starts. The browser side is {@code frontend/src/test/e2e/smoke/pinned-clock.js}.
 *
 * <p>Local-only: {@code @Profile("local & !prod")} and an opt-in property that only
 * {@code frontend/scripts/e2e-smoke-backend.sh} sets. The production clock ({@code AppConfig.clock()}) is untouched;
 * this bean is {@link Primary} only when it exists. It keeps the {@link RewindAwareClock} wrapper so the Rewind
 * header still works.
 */
@Configuration
@Profile("local & !prod")
@ConditionalOnProperty(name = "photocast.e2e.pinned-clock.fixed-instant")
public class E2ePinnedClock {

    /**
     * The pinned application clock.
     *
     * @param fixedInstant   the instant the application clock should read at {@code realStartEpochMs}
     * @param realStartEpochMs the wall-clock epoch milliseconds that instant is pinned to
     * @return a primary, rewind-aware clock offset from the system clock
     */
    @Bean
    @Primary
    public Clock pinnedApplicationClock(
            @Value("${photocast.e2e.pinned-clock.fixed-instant}") String fixedInstant,
            @Value("${photocast.e2e.pinned-clock.real-start-epoch-ms}") long realStartEpochMs) {
        return pinned(Instant.parse(fixedInstant), Instant.ofEpochMilli(realStartEpochMs));
    }

    /**
     * Builds the offset clock: system UTC shifted by the gap between the pinned and the real start.
     *
     * @param fixed     the instant the clock reads at {@code realStart}
     * @param realStart the wall-clock instant the pin was taken at
     * @return a rewind-aware clock reading {@code fixed} at {@code realStart} and ticking from there
     */
    static Clock pinned(Instant fixed, Instant realStart) {
        return new RewindAwareClock(Clock.offset(Clock.system(ZoneOffset.UTC), Duration.between(realStart, fixed)));
    }
}
