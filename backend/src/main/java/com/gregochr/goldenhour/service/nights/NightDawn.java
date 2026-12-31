package com.gregochr.goldenhour.service.nights;

import com.gregochr.solarutils.SolarCalculator;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;

/**
 * The instant the night named {@code date} became the current one: the nautical dawn of {@code date} that ended
 * the night before. The same rule as {@code AuroraForecastRunService}'s window, which keeps it package-private;
 * {@code NightDawnAgreementTest} pins the two together.
 */
@Component
class NightDawn {

    private static final double LATITUDE = 54.776;
    private static final double LONGITUDE = -1.575;
    private static final int NAUTICAL_BUFFER_MINUTES = 35;

    private final SolarCalculator solarCalculator;

    NightDawn(SolarCalculator solarCalculator) {
        this.solarCalculator = solarCalculator;
    }

    /**
     * The dawn of the given morning.
     *
     * @param date the morning, which is also the night that becomes current at it
     * @return nautical dawn in UTC
     */
    Instant of(LocalDate date) {
        return solarCalculator.civilDawn(LATITUDE, LONGITUDE, date, ZoneId.of("UTC"))
                .minusMinutes(NAUTICAL_BUFFER_MINUTES)
                .toInstant(ZoneOffset.UTC);
    }
}
