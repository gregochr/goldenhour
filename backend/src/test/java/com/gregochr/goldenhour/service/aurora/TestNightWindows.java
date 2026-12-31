package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.solarutils.SolarCalculator;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;

/**
 * {@link AuroraNightWindows} over a given (usually mocked) {@link SolarCalculator}, so a test keeps
 * stubbing civil dusk and dawn while the real 35-minute nautical rule in {@link SolarService} applies.
 */
public final class TestNightWindows {

    private TestNightWindows() {
    }

    /**
     * Night windows whose civil times come from {@code calculator}, asked in the {@code "UTC"} zone.
     *
     * @param calculator the calculator the test stubs
     * @return the night windows
     */
    public static AuroraNightWindows over(SolarCalculator calculator) {
        return new AuroraNightWindows(new SolarService() {
            @Override
            public LocalDateTime civilDawnUtc(double lat, double lon, LocalDate date) {
                return calculator.civilDawn(lat, lon, date, ZoneId.of("UTC"));
            }

            @Override
            public LocalDateTime civilDuskUtc(double lat, double lon, LocalDate date) {
                return calculator.civilDusk(lat, lon, date, ZoneId.of("UTC"));
            }
        });
    }
}
