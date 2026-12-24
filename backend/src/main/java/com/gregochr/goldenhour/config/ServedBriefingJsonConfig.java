package com.gregochr.goldenhour.config;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.LocationTideFact;
import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Keeps figures the client never reads off the wire, without changing what is stored.
 *
 * <p>These mix-ins go on the auto-configured Jackson 3 mapper only, the one HTTP responses are written by. The
 * briefing cache is written and read back by the separate Jackson 2 bean ({@link AppConfig#objectMapper()}), which
 * never sees them, so every field stays in {@code daily_briefing_cache} and {@code sky} (derived from the cloud,
 * visibility and weather-code figures) reads the same after a restart. {@code allowSetters} keeps the names readable
 * should this mapper ever read one of these records.
 */
@Configuration
public class ServedBriefingJsonConfig {

    /** The slot's weather figures behind {@code sky} and the verdict, which only the server uses. */
    @JsonIgnoreProperties(value = {
        "weatherCode", "visibilityMetres", "humidityPercent",
        "lowCloudPercent", "midCloudPercent", "highCloudPercent",
        "sunSideLowCloudPercent", "sunSideMidCloudPercent", "sunSideHighCloudPercent",
        "antiSunSideMidCloudPercent", "antiSunSideHighCloudPercent"
    }, allowSetters = true, ignoreUnknown = true)
    private abstract static class ServedWeather {
    }

    /** The tide's height at the light, which no line prints. */
    @JsonIgnoreProperties(value = "tideHeight", allowSetters = true, ignoreUnknown = true)
    private abstract static class ServedTide {
    }

    /**
     * Registers the mix-ins on the HTTP mapper.
     *
     * @return the customiser
     */
    @Bean
    JsonMapperBuilderCustomizer servedBriefingFields() {
        return builder -> builder
                .addMixIn(BriefingSlot.WeatherConditions.class, ServedWeather.class)
                .addMixIn(BriefingSlot.TideInfo.class, ServedTide.class)
                .addMixIn(LocationTideFact.class, ServedTide.class);
    }
}
