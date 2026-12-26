package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.RefreshRevocationReason;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Revokes every active refresh token of an account — the response to a replayed or raced refresh token
 * (login-registration plan §2 #13, §2 #14 rule 7).
 *
 * <p>A bean of its own, called by {@link AuthenticationService#refresh} in its OWN {@code REQUIRED}
 * transaction AFTER the rotation's transaction has ended: the revocation therefore COMMITS before the
 * refusal is thrown. Revoking inside the rotation's transaction and then throwing would roll the
 * revocation back with the exception and leave the replacement token usable — the pre-existing bug this
 * fixes. It is never {@code REQUIRES_NEW} nested inside an open transaction either, which would hold one
 * pooled connection while waiting for a second on a public, unlimited endpoint.
 */
@Component
public class RefreshFamilyRevoker {

    private static final Logger LOG = LoggerFactory.getLogger(RefreshFamilyRevoker.class);

    private final RefreshTokenRepository refreshTokenRepository;
    private final AppUserRepository userRepository;

    /**
     * Constructs the revoker.
     *
     * @param refreshTokenRepository sessions
     * @param userRepository         accounts, whose row is locked first
     */
    public RefreshFamilyRevoker(RefreshTokenRepository refreshTokenRepository, AppUserRepository userRepository) {
        this.refreshTokenRepository = refreshTokenRepository;
        this.userRepository = userRepository;
    }

    /**
     * Revokes every active refresh token for the user and logs why. The account row is locked first, as
     * on every path that writes refresh rows, so a renewal in flight commits wholly before (and is revoked
     * here) or wholly after.
     *
     * @param userId the account's primary key
     * @param reason what triggered the revocation (logged)
     */
    @Transactional
    public void revokeAll(Long userId, String reason) {
        userRepository.lockAccount(userId);
        int revoked = refreshTokenRepository.revokeAllActiveByUserId(userId, RefreshRevocationReason.REUSE.name());
        LOG.warn("Refresh token reuse detected (userId={}, {}): revoked {} active token(s)",
                userId, LogSanitizer.sanitize(reason), revoked);
    }
}
