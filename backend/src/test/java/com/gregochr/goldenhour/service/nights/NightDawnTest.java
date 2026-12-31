package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.TestNightWindows;
import com.gregochr.solarutils.SolarCalculator;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

/** {@link NightDawn} answers the dawn at which {@code AuroraForecastRunService} moves to the next night. */
class NightDawnTest {

    private static Instant currentNightEnd(LocalDate date) {
        Clock noonBefore = Clock.fixed(date.minusDays(1).atTime(12, 0).toInstant(ZoneOffset.UTC), ZoneOffset.UTC);
        return new AuroraForecastRunService(null, null, null, null, null, new AuroraProperties(),
                TestNightWindows.over(new SolarCalculator()), null, null, noonBefore).currentNight().endsAt();
    }

    @Test
    @DisplayName("the same instant as the current-night rule, in midwinter, at the equinox and in midsummer")
    void agreesWithTheCurrentNightRule() {
        NightDawn dawn = new NightDawn(new SolarCalculator());
        for (LocalDate date : new LocalDate[] {LocalDate.of(2027, 1, 4), LocalDate.of(2027, 3, 21),
                LocalDate.of(2027, 6, 21), LocalDate.of(2027, 10, 31)}) {
            assertThat(dawn.of(date)).as("%s", date).isEqualTo(currentNightEnd(date));
        }
    }
}
