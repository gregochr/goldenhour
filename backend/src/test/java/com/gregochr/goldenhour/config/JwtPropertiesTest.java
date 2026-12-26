package com.gregochr.goldenhour.config;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The renewal allowance setting: its default, its range, and that a value outside it stops start-up.
 */
class JwtPropertiesTest {

    @Configuration
    @EnableConfigurationProperties(JwtProperties.class)
    static class Bound {
    }

    private final ApplicationContextRunner runner = new ApplicationContextRunner()
            .withUserConfiguration(Bound.class);

    @Test
    @DisplayName("the default is 60 seconds")
    void defaultIsSixtySeconds() {
        assertThat(new JwtProperties().getRefreshRenewalAllowanceSeconds()).isEqualTo(60);
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 60, 299, 300})
    void acceptsTheRange(int seconds) {
        runner.withPropertyValues("jwt.refresh-renewal-allowance-seconds=" + seconds).run(context ->
                assertThat(context.getBean(JwtProperties.class).getRefreshRenewalAllowanceSeconds())
                        .isEqualTo(seconds));
    }

    @ParameterizedTest
    @ValueSource(ints = {-1, 301, 3600, Integer.MIN_VALUE, Integer.MAX_VALUE})
    void refusesOutsideTheRange(int seconds) {
        assertThatThrownBy(() -> new JwtProperties().setRefreshRenewalAllowanceSeconds(seconds))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("jwt.refresh-renewal-allowance-seconds must be 0 to 300, not " + seconds);
    }

    @ParameterizedTest
    @ValueSource(strings = {"-1", "301", "a-minute"})
    void aSillyValueStopsStartUp(String value) {
        runner.withPropertyValues("jwt.refresh-renewal-allowance-seconds=" + value)
                .run(context -> assertThat(context).getFailure()
                        .hasStackTraceContaining("jwt.refresh-renewal-allowance-seconds"));
    }
}
