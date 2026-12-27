package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.model.SpaceWeatherAlert;
import com.gregochr.goldenhour.model.SpaceWeatherData;

import java.time.Clock;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;

/**
 * Builds the synthetic Kp forecast and space-weather reading a simulated aurora run uses in place
 * of NOAA's.
 *
 * <p>Split out of {@link AuroraForecastRunService}; nothing here reaches a client or a repository.
 * ⚠️ The Kp windows read the injected clock (they have to overlap the nights the run selects),
 * while the synthetic reading times deliberately read the system clock, exactly as the run service
 * always did.
 */
final class AuroraSimulatedSpaceWeather {

    private static final int FORECAST_WINDOWS = 24;

    private static final int FORECAST_WINDOW_HOURS = 3;

    private AuroraSimulatedSpaceWeather() {
    }

    /**
     * Builds a 3-day KpForecast list at a fixed Kp value for simulation mode.
     *
     * <p>Creates 24 three-hour windows (72 h total) so that
     * {@link AuroraForecastRunService#maxKpInWindow} always finds a match regardless of the
     * computed dark window.
     *
     * @param kp    the simulated Kp index to use for every window
     * @param clock the injected clock the first window starts from
     * @return list of 24 forecast windows covering the next 72 hours
     */
    static List<KpForecast> kpForecast(double kp, Clock clock) {
        // From the injected clock, not the system one: these windows have to overlap the night
        // windows currentNightDate() selects, and two different "now"s cannot be made to.
        ZonedDateTime windowStart =
                ZonedDateTime.now(clock.withZone(ZoneOffset.UTC)).truncatedTo(ChronoUnit.HOURS);
        List<KpForecast> forecast = new ArrayList<>();
        for (int i = 0; i < FORECAST_WINDOWS; i++) {
            forecast.add(new KpForecast(windowStart, windowStart.plusHours(FORECAST_WINDOW_HOURS), kp));
            windowStart = windowStart.plusHours(FORECAST_WINDOW_HOURS);
        }
        return forecast;
    }

    /**
     * Builds a synthetic {@link SpaceWeatherData} from simulated values for use in the
     * Claude aurora interpretation call during simulation mode.
     *
     * <p>All fields are populated from the simulation request so Claude receives realistic
     * (if fake) geomagnetic context alongside real weather and lunar data.
     *
     * @param simData simulated NOAA data from the state cache
     * @param clock   the injected clock the Kp forecast windows start from
     * @return synthetic space weather data record
     */
    static SpaceWeatherData spaceWeather(AuroraStateCache.SimulatedNoaaData simData, Clock clock) {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        KpReading kpReading = new KpReading(now, simData.kp());
        SolarWindReading solarWind = new SolarWindReading(now, simData.bzNanoTesla(), 450.0, 5.0);
        OvationReading ovation = new OvationReading(now, simData.ovationProbability(), 55.0);

        return new SpaceWeatherData(
                List.of(kpReading),
                kpForecast(simData.kp(), clock),
                ovation,
                List.of(solarWind),
                alerts(simData, now));
    }

    private static List<SpaceWeatherAlert> alerts(AuroraStateCache.SimulatedNoaaData simData,
            ZonedDateTime now) {
        if (simData.gScale() != null && !simData.gScale().isBlank()) {
            return List.of(new SpaceWeatherAlert(
                    "A", "SIM-001", now,
                    "SIMULATION: Geomagnetic Storm " + simData.gScale() + " Alert Issued"));
        }
        return List.of();
    }
}
