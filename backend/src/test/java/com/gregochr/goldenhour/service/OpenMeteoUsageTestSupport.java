package com.gregochr.goldenhour.service;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

/** Test helper: a real {@link OpenMeteoUsage} on a fixed UTC clock, for constructors that now require one. */
final class OpenMeteoUsageTestSupport {

    private OpenMeteoUsageTestSupport() {
    }

    /**
     * A fresh counter pinned to midday UTC on 2026-06-15.
     *
     * @return a new real counter
     */
    static OpenMeteoUsage usage() {
        return new OpenMeteoUsage(Clock.fixed(Instant.parse("2026-06-15T12:00:00Z"), ZoneOffset.UTC));
    }
}
