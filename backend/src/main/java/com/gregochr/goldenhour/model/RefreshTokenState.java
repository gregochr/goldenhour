package com.gregochr.goldenhour.model;

import java.time.Instant;
import java.time.LocalDateTime;

/**
 * A refresh row's state as it is in the database now, read as a scalar projection so it is never the
 * stale instance a persistence context holds.
 *
 * @param id            the row's primary key
 * @param userId        the account the token belongs to
 * @param expiresAt     when the token expires
 * @param revoked       whether the token has been revoked
 * @param revokedReason why, by {@code RefreshRevocationReason} name, or null if not recorded
 * @param rotatedAt     when a renewal first swapped it, or null if none has
 * @param replacedById  the row that currently replaces it, or null if none does
 */
public record RefreshTokenState(Long id, Long userId, LocalDateTime expiresAt, boolean revoked,
        String revokedReason, Instant rotatedAt, Long replacedById) {
}
