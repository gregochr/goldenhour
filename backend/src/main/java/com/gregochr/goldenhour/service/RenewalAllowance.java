package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.JwtProperties;
import com.gregochr.goldenhour.entity.RefreshRevocationReason;
import com.gregochr.goldenhour.model.RefreshTokenState;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.Optional;

/**
 * Decides whether a used refresh token may still be renewed once more, for a device that never received
 * the answer to its renewal.
 *
 * <p>All of these must hold: the allowance is switched on; a renewal swapped the token (not a sign-out,
 * a credential change or anything else); no more than the allowance has passed since its FIRST swap;
 * neither the token nor its replacement has expired; and the replacement belongs to the same account and
 * its refresh token has not been used or revoked. (Its access token may have been used: the caller
 * raises the account's credential version when it renews again.) Anything else is not allowed. The caller
 * holds the account's row lock.
 */
@Component
public class RenewalAllowance {

    private final RefreshTokenRepository refreshTokenRepository;
    private final JwtProperties jwtProperties;

    /**
     * Constructs the rule.
     *
     * @param refreshTokenRepository sessions
     * @param jwtProperties          the configured allowance
     */
    public RenewalAllowance(RefreshTokenRepository refreshTokenRepository, JwtProperties jwtProperties) {
        this.refreshTokenRepository = refreshTokenRepository;
        this.jwtProperties = jwtProperties;
    }

    /**
     * Returns the replacement, its refresh token not used, that a used token may still be renewed over.
     *
     * @param presented the used token's row, as read under the account lock
     * @param now       the current instant
     * @param localNow  the same instant as the wall-clock time the expiry columns are written in
     * @return the replacement to set aside, or empty if the token may not be renewed
     */
    Optional<RefreshTokenState> unusedReplacement(RefreshTokenState presented, Instant now,
            LocalDateTime localNow) {
        int seconds = jwtProperties.getRefreshRenewalAllowanceSeconds();
        if (seconds == 0 || !swappedWithin(presented, now, Duration.ofSeconds(seconds))
                || presented.expiresAt().isBefore(localNow)) {
            return Optional.empty();
        }
        return refreshTokenRepository.findStateById(presented.replacedById())
                .filter(next -> !next.revoked() && next.userId().equals(presented.userId())
                        && !next.expiresAt().isBefore(localNow));
    }

    private static boolean swappedWithin(RefreshTokenState presented, Instant now, Duration allowance) {
        if (!presented.revoked() || presented.rotatedAt() == null || presented.replacedById() == null
                || !RefreshRevocationReason.ROTATED.name().equals(presented.revokedReason())) {
            return false;
        }
        Duration elapsed = Duration.between(presented.rotatedAt(), now);
        return !elapsed.isNegative() && elapsed.compareTo(allowance) <= 0;
    }
}
