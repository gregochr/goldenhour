package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.SpaceWeatherAlert;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for {@link AuroraSimulatedSpaceWeather}.
 */
class AuroraSimulatedSpaceWeatherTest {

    private static final Clock CLOCK =
            Clock.fixed(Instant.parse("2027-02-10T22:41:17Z"), ZoneOffset.UTC);

    @Test
    @DisplayName("the Kp forecast is 24 three-hour windows from the clock's hour, each at the given Kp")
    void kpForecast_twentyFourThreeHourWindows() {
        List<KpForecast> forecast = AuroraSimulatedSpaceWeather.kpForecast(6.5, CLOCK);

        assertThat(forecast).hasSize(24);
        ZonedDateTime start = ZonedDateTime.parse("2027-02-10T22:00:00Z");
        assertThat(forecast.get(0)).isEqualTo(new KpForecast(start, start.plusHours(3), 6.5));
        assertThat(forecast.get(1).from()).isEqualTo(start.plusHours(3));
        assertThat(forecast.get(23)).isEqualTo(
                new KpForecast(start.plusHours(69), start.plusHours(72), 6.5));
        assertThat(forecast).extracting(KpForecast::kp).containsOnly(6.5);
    }

    @Test
    @DisplayName("a clock in another zone still starts the windows at the UTC hour")
    void kpForecast_nonUtcClock_startsAtUtcHour() {
        Clock tokyo = Clock.fixed(Instant.parse("2027-02-10T22:41:17Z"), ZoneOffset.ofHours(9));

        List<KpForecast> forecast = AuroraSimulatedSpaceWeather.kpForecast(1.0, tokyo);

        assertThat(forecast.get(0).from()).isEqualTo(ZonedDateTime.parse("2027-02-10T22:00:00Z"));
        assertThat(forecast.get(0).from().getOffset()).isEqualTo(ZoneOffset.UTC);
    }

    @Test
    @DisplayName("a G-scale simulation carries one SIM-001 alert naming the storm level")
    void spaceWeather_withGScale_hasAlert() {
        AuroraStateCache.SimulatedNoaaData sim = new AuroraStateCache.SimulatedNoaaData(7.0, 80.5, -9.25, "G3");

        SpaceWeatherData data = AuroraSimulatedSpaceWeather.spaceWeather(sim, CLOCK);

        assertThat(data.activeAlerts()).hasSize(1);
        SpaceWeatherAlert alert = data.activeAlerts().get(0);
        assertThat(alert.messageType()).isEqualTo("A");
        assertThat(alert.messageId()).isEqualTo("SIM-001");
        assertThat(alert.message()).isEqualTo("SIMULATION: Geomagnetic Storm G3 Alert Issued");
        assertThat(data.recentKp()).hasSize(1);
        assertThat(data.recentKp().get(0).kp()).isEqualTo(7.0);
        assertThat(data.kpForecast()).hasSize(24);
        assertThat(data.kpForecast().get(0).kp()).isEqualTo(7.0);
        assertThat(data.ovation().probabilityAtLatitude()).isEqualTo(80.5);
        assertThat(data.ovation().latitude()).isEqualTo(55.0);
        assertThat(data.recentSolarWind()).hasSize(1);
        assertThat(data.recentSolarWind().get(0).bzNanoTesla()).isEqualTo(-9.25);
        assertThat(data.recentSolarWind().get(0).speedKmPerSec()).isEqualTo(450.0);
        assertThat(data.recentSolarWind().get(0).densityPerCm3()).isEqualTo(5.0);
    }

    @Test
    @DisplayName("a null, empty or blank G-scale gives no alert")
    void spaceWeather_withoutGScale_hasNoAlert() {
        assertThat(AuroraSimulatedSpaceWeather.spaceWeather(
                new AuroraStateCache.SimulatedNoaaData(5.0, 50.0, -5.0, null), CLOCK).activeAlerts()).isEmpty();
        assertThat(AuroraSimulatedSpaceWeather.spaceWeather(
                new AuroraStateCache.SimulatedNoaaData(5.0, 50.0, -5.0, ""), CLOCK).activeAlerts()).isEmpty();
        assertThat(AuroraSimulatedSpaceWeather.spaceWeather(
                new AuroraStateCache.SimulatedNoaaData(5.0, 50.0, -5.0, "   "), CLOCK).activeAlerts()).isEmpty();
    }

    @Test
    @DisplayName("reading and alert times come from the system clock while the Kp windows come from the injected one")
    void spaceWeather_readingTimesAreSystemClock_kpWindowsAreInjectedClock() {
        AuroraStateCache.SimulatedNoaaData sim = new AuroraStateCache.SimulatedNoaaData(6.0, 70.0, -4.0, "G2");

        Instant before = Instant.now();
        SpaceWeatherData data = AuroraSimulatedSpaceWeather.spaceWeather(sim, CLOCK);
        Instant after = Instant.now();

        assertThat(data.recentKp().get(0).timestamp().toInstant()).isBetween(before, after);
        assertThat(data.ovation().forecastTime().toInstant()).isBetween(before, after);
        assertThat(data.recentSolarWind().get(0).timestamp().toInstant()).isBetween(before, after);
        assertThat(data.activeAlerts().get(0).issueDatetime().toInstant()).isBetween(before, after);
        assertThat(data.kpForecast().get(0).from()).isEqualTo(ZonedDateTime.parse("2027-02-10T22:00:00Z"));
    }
}
