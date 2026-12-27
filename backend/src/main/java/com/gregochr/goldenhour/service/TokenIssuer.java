package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.JwtProperties;
import com.gregochr.goldenhour.entity.RefreshRevocationReason;
import com.gregochr.goldenhour.entity.RefreshTokenEntity;
import com.gregochr.goldenhour.exception.InvalidCredentialsException;
import com.gregochr.goldenhour.model.AuthTokens;
import com.gregochr.goldenhour.model.RefreshTokenState;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.AppUserRepository.LockedAccount;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.Date;
import java.util.Objects;
import java.util.Optional;

/**
 * The one place access and refresh tokens are issued and refresh rows inserted
 * (login-registration plan §2 #13).
 *
 * <p>Issuance is serialised against {@link CredentialChangeWriter}: both take the user-row lock FIRST
 * (the parent-before-children order every credential path uses). A login that verified the OLD hash just
 * before a credential change committed would otherwise issue an access token carrying the NEW
 * credential version (read after the bump) and insert a refresh row after the revocation. Under the
 * lock {@link #issue} re-reads the stored hash, the credential version and the enabled flag as a SCALAR
 * projection — never a locked entity, which under open-session-in-view is the stale instance the request
 * already holds — and refuses with the generic failure if the hash is not the one the caller verified or
 * the account is disabled. So either the issue commits wholly before the change, whose revocation then
 * catches the new refresh row and whose version bump makes the issued {@code cv} stale, or wholly after
 * it, and sees the new hash.
 *
 * <p>A bean of its own so callers reach it through the Spring proxy: a method on
 * {@link AuthenticationService} would be reached by self-invocation, which bypasses
 * {@code @Transactional}.
 */
@Component
public class TokenIssuer {

    private static final Logger LOG = LoggerFactory.getLogger(TokenIssuer.class);

    /** The generic failure: it never says whether the hash moved or the account was disabled. */
    static final String ISSUE_REFUSED = "Invalid username or password";

    /** Generic message for all invalid-refresh-token outcomes, to avoid leaking token state. */
    static final String INVALID_TOKEN_MESSAGE = "Refresh token is invalid or expired";

    /** How a refresh-token rotation ended. */
    public enum RotationStatus {
        /**
         * A new pair was issued: the presented token was consumed, or had been swapped within the
         * renewal allowance and its replacement's refresh token has not been used.
         */
        ROTATED,
        /** The presented token had already been used or revoked: evidence it was stolen. */
        REVOKED_SEEN,
        /**
         * The presented token was revoked by a credential change that came after it was issued — a
         * password change, a reset, a disable. Another device presenting its now-dead token is the
         * expected sequel to such a change, not theft, and must not revoke the family: that would sign
         * out the device that changed the password and was just handed fresh tokens.
         */
        REVOKED_BY_CREDENTIAL_CHANGE,
        /** The presented token was ended by a sign-out. Not theft: refused, and nothing else happens. */
        REVOKED_BY_LOGOUT,
        /** A concurrent refresh consumed the token first: the same evidence. */
        LOST_RACE
    }

    /**
     * The result of {@link #rotate}: an outcome instead of an exception, so the caller can commit the
     * theft response (revoking the family) before refusing.
     *
     * @param status the way the rotation ended
     * @param userId the account the presented token belonged to
     * @param tokens the new pair when {@link RotationStatus#ROTATED}, else null
     */
    public record Rotation(RotationStatus status, Long userId, AuthTokens tokens) {
    }

    private final AppUserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final JwtService jwtService;
    private final JwtProperties jwtProperties;
    private final RenewalAllowance allowance;
    private final Clock clock;

    /**
     * Constructs the issuer.
     *
     * @param userRepository         accounts
     * @param refreshTokenRepository sessions
     * @param jwtService             token generation and hashing
     * @param jwtProperties          token expiry configuration
     * @param allowance              whether a used token may be renewed once more
     * @param clock                  the application clock, read inside the transaction
     */
    public TokenIssuer(AppUserRepository userRepository, RefreshTokenRepository refreshTokenRepository,
            JwtService jwtService, JwtProperties jwtProperties, RenewalAllowance allowance, Clock clock) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.jwtService = jwtService;
        this.jwtProperties = jwtProperties;
        this.allowance = allowance;
        this.clock = clock;
    }

    /**
     * Issues an access and refresh token pair for an account whose password hash the caller has just
     * verified or written.
     *
     * @param userId               the account's primary key
     * @param verifiedPasswordHash the hash the caller matched (login), wrote (set-password, reset,
     *                             change-password) or read under the lock (refresh)
     * @return the issued tokens and user fields
     * @throws InvalidCredentialsException with the generic failure if the account is gone or disabled,
     *                                     or its stored hash is no longer the one the caller verified
     */
    @Transactional
    public AuthTokens issue(Long userId, String verifiedPasswordHash) {
        LockedAccount account = userRepository.lockAccount(userId).orElse(null);
        if (account == null || !account.active()
                || !Objects.equals(account.password(), verifiedPasswordHash)) {
            throw new InvalidCredentialsException(ISSUE_REFUSED);
        }
        return issueUnderLock(userId, account).tokens();
    }

    /**
     * Rotates a refresh token: locks the account, consumes the presented token with a database-level
     * compare-and-set and issues a new pair, in one transaction — returning an OUTCOME for the theft
     * cases rather than throwing, so the caller's family revocation commits before the refusal is thrown
     * (a thrown runtime exception here would roll the revocation back with it).
     *
     * <p>A used token is renewed once more when {@link RenewalAllowance} says so: the replacement, whose
     * refresh token has not been used, is revoked, the account's credential version is raised (so the
     * replacement's access token stops at its next request, and the account's other devices renew once)
     * and a new pair is issued, all in the same transaction.
     *
     * <p>The account row is locked BEFORE any write to a refresh row, the order every credential path
     * uses; the reverse deadlocked against {@link CredentialChangeWriter}, which holds the user row and
     * then revokes refresh rows.
     *
     * @param refreshTokenHash the SHA-256 hash of the presented refresh token
     * @return how the rotation ended
     * @throws InvalidCredentialsException if the token is unknown or expired, or the account is gone or
     *                                     disabled; nothing has been written in those cases
     */
    @Transactional
    public Rotation rotate(String refreshTokenHash) {
        RefreshTokenEntity stored = refreshTokenRepository.findByTokenHash(refreshTokenHash).orElse(null);
        if (stored == null) {
            throw new InvalidCredentialsException(INVALID_TOKEN_MESSAGE);
        }
        Long userId = stored.getUserId();
        if (stored.isRevoked()) {
            return usedToken(refreshTokenHash, stored, userRepository.lockAccount(userId).orElse(null),
                    RotationStatus.REVOKED_SEEN);
        }
        if (stored.getExpiresAt().isBefore(localNow(now()))) {
            throw new InvalidCredentialsException(INVALID_TOKEN_MESSAGE);
        }

        LockedAccount account = userRepository.lockAccount(userId).orElse(null);
        if (account == null || !account.enabled()) {
            throw new InvalidCredentialsException("User not found or disabled");
        }

        // Atomic compare-and-set: only one concurrent refresh can consume the token.
        if (refreshTokenRepository.markRotated(refreshTokenHash, now()) != 1) {
            // Consumed while this request waited for the lock.
            return usedToken(refreshTokenHash, stored, account, RotationStatus.LOST_RACE);
        }
        return rotated(refreshTokenHash, userId, account);
    }

    /**
     * Ends the renewal a swapped token could still be granted: its unused replacement is revoked as
     * signed out, and the token itself is recorded as signed out, so sending it again is only refused.
     * For a sign-out that presents a token whose replacement the device never received.
     * Does nothing unless {@link RenewalAllowance} would allow the renewal. It does not raise the
     * account's credential version; a caller that has not done so must when this returns true.
     *
     * @param refreshTokenHash the SHA-256 hash of the presented refresh token
     * @param userId           the account the token belongs to
     * @return true if this call revoked a replacement
     */
    @Transactional
    public boolean endRenewal(String refreshTokenHash, Long userId) {
        userRepository.lockAccount(userId);
        Instant now = now();
        boolean ended = refreshTokenRepository.findStateByTokenHash(refreshTokenHash)
                .filter(state -> state.userId().equals(userId))
                .flatMap(state -> allowance.unusedReplacement(state, now, localNow(now)))
                .map(next -> refreshTokenRepository.revokeByIdIfActive(next.id(),
                        RefreshRevocationReason.LOGGED_OUT.name()) == 1)
                .orElse(false);
        if (ended) {
            refreshTokenRepository.recordReasonOnRevoked(refreshTokenHash,
                    RefreshRevocationReason.LOGGED_OUT.name());
        }
        return ended;
    }

    /** A used or revoked token: renewed once more if allowed, else the outcome that refuses it. */
    private Rotation usedToken(String hash, RefreshTokenEntity stored, LockedAccount account,
            RotationStatus otherwise) {
        Long userId = stored.getUserId();
        Optional<RefreshTokenState> state = refreshTokenRepository.findStateByTokenHash(hash);
        if (account != null && account.enabled() && state.isPresent()) {
            Rotation renewed = renewedAgain(hash, state.get());
            if (renewed != null) {
                return renewed;
            }
        }
        String reason = state.map(RefreshTokenState::revokedReason).orElse(null);
        if (RefreshRevocationReason.LOGGED_OUT.name().equals(reason)) {
            return new Rotation(RotationStatus.REVOKED_BY_LOGOUT, userId, null);
        }
        // Not theft when a credential change ended it: recorded as such, or (a row with no record, or
        // one swapped before the change) issued before the change.
        boolean credentialChange = RefreshRevocationReason.CREDENTIAL_CHANGE.name().equals(reason)
                || issuedBeforeCredentialChange(stored, userId);
        return new Rotation(credentialChange ? RotationStatus.REVOKED_BY_CREDENTIAL_CHANGE : otherwise,
                userId, null);
    }

    private Rotation renewedAgain(String hash, RefreshTokenState state) {
        Instant now = now();
        RefreshTokenState unused = allowance.unusedReplacement(state, now, localNow(now)).orElse(null);
        if (unused == null || refreshTokenRepository.revokeByIdIfActive(unused.id(),
                RefreshRevocationReason.SUPERSEDED.name()) != 1) {
            return null;
        }
        LOG.info("Refresh renewal repeated for user id {}, {}s after the first", state.userId(),
                Duration.between(state.rotatedAt(), now).toSeconds());
        // The replacement's access token may have been used though its refresh token was not.
        userRepository.bumpCredentialsVersion(state.userId());
        return rotated(hash, state.userId(), userRepository.lockAccount(state.userId()).orElseThrow());
    }

    /** Issues the pair and records its row as the presented token's replacement. */
    private Rotation rotated(String presentedHash, Long userId, LockedAccount account) {
        Issued issued = issueUnderLock(userId, account);
        refreshTokenRepository.recordReplacement(presentedHash, issued.rowId());
        return new Rotation(RotationStatus.ROTATED, userId, issued.tokens());
    }

    /** The current instant, at the database's precision. */
    private Instant now() {
        return clock.instant().truncatedTo(ChronoUnit.MICROS);
    }

    /** An instant as the wall-clock time the expiry column is written and compared in. */
    private static LocalDateTime localNow(Instant instant) {
        return LocalDateTime.ofInstant(instant, ZoneId.systemDefault());
    }

    /**
     * Reports whether the token was issued before the account's credentials last changed. A refresh row
     * has no issue instant of its own, so it is derived from its expiry (a wall-clock {@code LocalDateTime}
     * taken in the JVM's zone when it was issued) and the configured lifetime. Every
     * token live at a credential change is revoked BY it, so a revoked token older than the stamp says
     * nothing about theft; one issued after the stamp was not ended by that change. A scalar read, not a lock:
     * the decision needs no atomicity.
     */
    private boolean issuedBeforeCredentialChange(RefreshTokenEntity token, Long userId) {
        Instant changedAt = userRepository.findCredentialsChangedAt(userId).orElse(null);
        if (changedAt == null) {
            return false;
        }
        // Subtract the lifetime in wall-clock time, then convert: the expiry was written as the JVM's local
        // date-time plus whole days, and a DST change inside the window makes 30 days of Instant arithmetic
        // an hour off.
        Instant issuedAt = token.getExpiresAt().minusDays(jwtProperties.getRefreshTokenExpiryDays())
                .atZone(ZoneId.systemDefault()).toInstant();
        return issuedAt.isBefore(changedAt);
    }

    /** A new pair and the refresh row that holds its hash. */
    private record Issued(AuthTokens tokens, Long rowId) {
    }

    private Issued issueUnderLock(Long userId, LockedAccount account) {
        String accessToken = jwtService.generateAccessToken(account.username(), account.role(), userId,
                account.credentialsVersion());
        String rawRefresh = jwtService.generateRefreshToken();
        String refreshHash = jwtService.hashToken(rawRefresh);
        Date accessExpiresAt = jwtService.extractExpiry(accessToken);

        LocalDateTime refreshExpiresAt = localNow(now())
                .plusDays(jwtProperties.getRefreshTokenExpiryDays());
        RefreshTokenEntity row = RefreshTokenEntity.builder()
                .tokenHash(refreshHash)
                .userId(userId)
                .expiresAt(refreshExpiresAt)
                .revoked(false)
                .build();
        refreshTokenRepository.save(row);

        AuthTokens tokens = new AuthTokens(
                accessToken,
                rawRefresh,
                accessExpiresAt.toInstant(),
                refreshExpiresAt.toInstant(ZoneOffset.UTC),
                account.username(),
                account.role().name(),
                account.passwordChangeRequired(),
                account.marketingEmailOptIn(),
                account.termsVersion());
        return new Issued(tokens, row.getId());
    }
}
