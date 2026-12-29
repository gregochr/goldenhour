package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SolarEvent;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;

/** When V251's schedule fires, all year, beside a sun-relative afternoon cycle. */
class AstroFallbackTimingTest {

    private final SolarTriggerFactory factory = new SolarTriggerFactory(
            new SolarService(), new SolarReferencePoint("54.776", "-1.575"));

    @Test
    @DisplayName("every day of a year it is solar, 90 minutes after a cycle 150 minutes before sunset")
    void allYear() {
        SolarOffsetTrigger astro = factory.create("astro_conditions_refresh", SolarEvent.SUNSET, 60,
                "0 30 19 * * *");
        SolarOffsetTrigger cycle = factory.create("intraday_forecast_refresh", SolarEvent.SUNSET, 150,
                "0 0 14 * * *");
        for (LocalDate day = LocalDate.of(2027, 1, 1); day.getYear() == 2027; day = day.plusDays(1)) {
            SolarOffsetTrigger.Fire fire = astro.fireFor(day);
            assertThat(fire.usable()).as("%s %s", day, fire.fallbackReason()).isTrue();
            assertThat(Duration.between(cycle.fireFor(day).fire(), fire.fire())).isEqualTo(Duration.ofMinutes(90));
        }
    }

    @Test
    @DisplayName("midsummer fires after 20:00 UK, which only the astro job may")
    void midsummer() {
        LocalDate day = LocalDate.of(2027, 6, 21);

        SolarOffsetTrigger.Fire astro = factory.create("astro_conditions_refresh", SolarEvent.SUNSET, 60, null)
                .fireFor(day);
        SolarOffsetTrigger.Fire other = factory.create("intraday_forecast_refresh", SolarEvent.SUNSET, 60, null)
                .fireFor(day);

        assertThat(astro.usable()).isTrue();
        assertThat(astro.fire().atZone(ZoneId.of("Europe/London")).toLocalTime()).isAfter(LocalTime.of(20, 0));
        assertThat(other.usable()).isFalse();
    }
}
