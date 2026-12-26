package com.gregochr.goldenhour.config;

import lombok.Getter;
import lombok.Setter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * Typed configuration properties for JWT token generation.
 *
 * <p>Bound from the {@code jwt} prefix in {@code application.yml}.
 */
@Component
@ConfigurationProperties(prefix = "jwt")
@Getter
@Setter
public class JwtProperties {

    /** Base64-encoded HMAC-SHA256 signing secret (minimum 256 bits). */
    private String secret;

    /** Lifetime of issued access tokens in hours. */
    private int accessTokenExpiryHours = 24;

    /** Lifetime of issued refresh tokens in days. */
    private int refreshTokenExpiryDays = 30;

    /** The longest renewal allowance that may be configured. */
    public static final int MAX_RENEWAL_ALLOWANCE_SECONDS = 300;

    /**
     * How long after a refresh token is first swapped it may be renewed once more, while its
     * replacement's refresh token has not been used; 0 turns this off.
     */
    private int refreshRenewalAllowanceSeconds = 60;

    /**
     * Sets the renewal allowance, refusing a value that would not be one.
     *
     * @param seconds 0 to {@value #MAX_RENEWAL_ALLOWANCE_SECONDS}
     * @throws IllegalArgumentException outside that range, which fails start-up
     */
    public void setRefreshRenewalAllowanceSeconds(int seconds) {
        if (seconds < 0 || seconds > MAX_RENEWAL_ALLOWANCE_SECONDS) {
            throw new IllegalArgumentException("jwt.refresh-renewal-allowance-seconds must be 0 to "
                    + MAX_RENEWAL_ALLOWANCE_SECONDS + ", not " + seconds);
        }
        this.refreshRenewalAllowanceSeconds = seconds;
    }
}
