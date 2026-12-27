package com.gregochr.goldenhour.config;

import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoUsage;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Registers health probe beans for external service monitoring.
 *
 * <p>These are defined as {@code @Bean} methods rather than {@code @Component} classes
 * so they are excluded from {@code @WebMvcTest} component scanning, which would fail
 * to resolve their dependencies.
 */
@Configuration
public class HealthProbeConfig {

    /**
     * Open-Meteo weather API health probe.
     *
     * @param openMeteoClient the client whose cool-off the probe respects
     * @param openMeteoUsage  the daily usage counter the probe is recorded in
     * @return health indicator bean
     */
    @Bean("openMeteo")
    public OpenMeteoHealthIndicator openMeteoHealthIndicator(OpenMeteoClient openMeteoClient,
                                                            OpenMeteoUsage openMeteoUsage) {
        return new OpenMeteoHealthIndicator(openMeteoClient, openMeteoUsage);
    }

    /**
     * WorldTides API health probe.
     *
     * @param worldTidesProperties WorldTides configuration
     * @return health indicator bean
     */
    @Bean("tideCheck")
    public TideCheckHealthIndicator tideCheckHealthIndicator(WorldTidesProperties worldTidesProperties) {
        return new TideCheckHealthIndicator(worldTidesProperties);
    }

    /**
     * Anthropic Claude API health probe.
     *
     * @param anthropicProperties Anthropic configuration
     * @return health indicator bean
     */
    @Bean("claudeApi")
    public ClaudeApiHealthIndicator claudeApiHealthIndicator(AnthropicProperties anthropicProperties) {
        return new ClaudeApiHealthIndicator(anthropicProperties);
    }
}
