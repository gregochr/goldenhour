package com.gregochr.goldenhour.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * Bound to the {@code aurora} section of {@code application.yml}.
 *
 * <p>Controls aurora polling, NOAA SWPC endpoint URLs, Met Office scraping,
 * geomagnetic trigger thresholds, Bortle filtering, and the light-pollution
 * enrichment API key.
 */
@Component
@ConfigurationProperties(prefix = "aurora")
@Getter
@Setter
public class AuroraProperties {

    /** Whether the aurora polling job is active. Defaults to {@code true}. */
    private boolean enabled = true;

    /** API key for lightpollutionmap.info QueryRaster endpoint. */
    private String lightPollutionApiKey;

    /** Light pollution API configuration. */
    private LightPollutionConfig lightPollution = new LightPollutionConfig();

    /** NOAA SWPC endpoint configuration. */
    private NoaaConfig noaa = new NoaaConfig();

    /** Thresholds that trigger a NOTIFY from the state machine. */
    private TriggerConfig triggers = new TriggerConfig();

    /** Bortle class upper bounds for aurora candidate selection. */
    private BortleThreshold bortleThreshold = new BortleThreshold();

    /**
     * NOAA SWPC endpoint URLs, and how long a reader's request leaves a bad feed alone.
     */
    @Getter
    @Setter
    public static class NoaaConfig {

        /** Current Kp index endpoint. */
        private String kpUrl =
                "https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json";

        /** 3-day Kp forecast endpoint. */
        private String kpForecastUrl =
                "https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json";

        /** OVATION aurora probability grid endpoint (~900KB). */
        private String ovationUrl =
                "https://services.swpc.noaa.gov/json/ovation_aurora_latest.json";

        /** Real-time solar wind magnetic field (Bz) endpoint. */
        private String solarWindUrl =
                "https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json";

        /** Real-time solar wind plasma (speed and density) endpoint. */
        private String solarWindPlasmaUrl =
                "https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json";

        /** Active G-scale watches/warnings/alerts endpoint. */
        private String alertsUrl =
                "https://services.swpc.noaa.gov/products/alerts.json";

        /**
         * How long a reader's request leaves a feed alone after one bad answer; it doubles with each
         * further one. The aurora poller is not held back. Defaults to 1 minute.
         */
        private Duration backOffInitial = Duration.ofMinutes(1);

        /** The longest a reader's request leaves a feed alone. Defaults to 15 minutes. */
        private Duration backOffMax = Duration.ofMinutes(15);
    }

    /**
     * Thresholds that trigger a state machine NOTIFY.
     */
    @Getter
    @Setter
    public static class TriggerConfig {

        /** Minimum Kp index to trigger MODERATE alert. Defaults to 5. */
        private double kpThreshold = 5.0;

        /** Minimum OVATION aurora probability (%) at ~55°N to trigger. Defaults to 20. */
        private double ovationProbabilityThreshold = 20.0;

        /**
         * Hours ahead the aurora batch job's alert-level check reads the Kp forecast
         * ({@code AuroraOrchestrator.deriveAlertLevel}). The polling job does not use it: both of
         * its polls read the forecast to tonight's dawn. Defaults to 6.
         */
        private int kpForecastLookaheadHours = 6;
    }

    /**
     * Light pollution API configuration (lightpollutionmap.info).
     */
    @Getter
    @Setter
    public static class LightPollutionConfig {

        /** Base URL for the QueryRaster API. */
        private String apiUrl = "https://www.lightpollutionmap.info/api/queryraster";

        /** Data layer to query (e.g. sb_2025 for Sky Brightness 2025). */
        private String queryLayer = "sb_2025";
    }

    /**
     * Bortle class upper bounds for aurora candidate selection.
     */
    @Getter
    @Setter
    public static class BortleThreshold {

        /** Maximum Bortle class to include for MODERATE alerts. Defaults to 4. */
        private int moderate = 4;

        /** Maximum Bortle class to include for STRONG alerts. Defaults to 5. */
        private int strong = 5;
    }
}
