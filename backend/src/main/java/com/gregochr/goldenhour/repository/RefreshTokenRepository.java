package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.RefreshTokenEntity;
import com.gregochr.goldenhour.model.RefreshTokenState;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.Optional;

/**
 * Spring Data repository for {@link RefreshTokenEntity}.
 */
public interface RefreshTokenRepository extends JpaRepository<RefreshTokenEntity, Long> {

    /**
     * Finds a stored token by its SHA-256 hash.
     *
     * @param tokenHash the hex-encoded SHA-256 digest of the raw token
     * @return an {@link Optional} containing the token record, or empty if not found
     */
    Optional<RefreshTokenEntity> findByTokenHash(String tokenHash);

    /** The projection behind {@link #findStateByTokenHash} and {@link #findStateById}. */
    String STATE_SELECT = "SELECT new com.gregochr.goldenhour.model.RefreshTokenState("
            + "t.id, t.userId, t.expiresAt, t.revoked, t.revokedReason, t.rotatedAt, t.replacedById) "
            + "FROM RefreshTokenEntity t ";

    /**
     * Reads a token's state as it is in the database now, never the entity a persistence context holds.
     * Call it under the account's row lock to decide on it.
     *
     * @param tokenHash the hex-encoded SHA-256 digest of the raw token
     * @return the state, or empty if no such token
     */
    @Query(STATE_SELECT + "WHERE t.tokenHash = :tokenHash")
    Optional<RefreshTokenState> findStateByTokenHash(@Param("tokenHash") String tokenHash);

    /**
     * {@link #findStateByTokenHash} by primary key, for a token's replacement.
     *
     * @param id the row's primary key
     * @return the state, or empty if the row is gone
     */
    @Query(STATE_SELECT + "WHERE t.id = :id")
    Optional<RefreshTokenState> findStateById(@Param("id") Long id);

    /**
     * Atomically swaps a token out for a renewal: revokes it, records why and when, but only if it is
     * still active.
     *
     * <p>This is a database-level compare-and-set: the {@code revoked = false} predicate guarantees that
     * of two concurrent renewals presenting the same token, exactly one sees an update count of 1.
     *
     * @param tokenHash the hex-encoded SHA-256 digest of the raw token
     * @param rotatedAt the instant of this first swap
     * @return 1 if this call swapped the token, 0 otherwise
     */
    @Modifying
    @Transactional
    @Query("UPDATE RefreshTokenEntity t SET t.revoked = true, t.revokedReason = 'ROTATED', "
            + "t.rotatedAt = :rotatedAt WHERE t.tokenHash = :tokenHash AND t.revoked = false")
    int markRotated(@Param("tokenHash") String tokenHash, @Param("rotatedAt") Instant rotatedAt);

    /**
     * Records which row now replaces a swapped token. The first swap's instant is not touched.
     *
     * @param tokenHash     the swapped token
     * @param replacementId the replacement row
     * @return the number of rows updated
     */
    @Modifying
    @Transactional
    @Query("UPDATE RefreshTokenEntity t SET t.replacedById = :replacementId WHERE t.tokenHash = :tokenHash")
    int recordReplacement(@Param("tokenHash") String tokenHash, @Param("replacementId") Long replacementId);

    /**
     * Atomically revokes the token with the given hash, but only if it is still active.
     *
     * @param tokenHash the hex-encoded SHA-256 digest of the raw token
     * @param reason    the {@code RefreshRevocationReason} name to record
     * @return the number of rows updated: 1 if this call revoked the token, 0 otherwise
     */
    @Modifying
    @Transactional
    @Query("UPDATE RefreshTokenEntity t SET t.revoked = true, t.revokedReason = :reason "
            + "WHERE t.tokenHash = :tokenHash AND t.revoked = false")
    int revokeIfActive(@Param("tokenHash") String tokenHash, @Param("reason") String reason);

    /**
     * Records a sign-out on a token that is already revoked: presenting it is then refused and nothing else.
     *
     * @param tokenHash the hex-encoded SHA-256 digest of the raw token
     * @param reason    the {@code RefreshRevocationReason} name to record
     * @return the number of rows updated
     */
    @Modifying
    @Transactional
    @Query("UPDATE RefreshTokenEntity t SET t.revokedReason = :reason "
            + "WHERE t.tokenHash = :tokenHash AND t.revoked = true")
    int recordReasonOnRevoked(@Param("tokenHash") String tokenHash, @Param("reason") String reason);

    /**
     * {@link #revokeIfActive} by primary key.
     *
     * @param id     the row's primary key
     * @param reason the {@code RefreshRevocationReason} name to record
     * @return the number of rows updated: 1 if this call revoked the token, 0 otherwise
     */
    @Modifying
    @Transactional
    @Query("UPDATE RefreshTokenEntity t SET t.revoked = true, t.revokedReason = :reason "
            + "WHERE t.id = :id AND t.revoked = false")
    int revokeByIdIfActive(@Param("id") Long id, @Param("reason") String reason);

    /**
     * Revokes every active refresh token belonging to the given user.
     *
     * <p>Used by a credential change and by reuse detection: presenting a used token indicates that it
     * was copied, so every session must re-authenticate.
     *
     * @param userId the user whose tokens should be revoked
     * @param reason the {@code RefreshRevocationReason} name to record
     * @return the number of tokens revoked
     */
    @Modifying
    @Transactional
    @Query("UPDATE RefreshTokenEntity t SET t.revoked = true, t.revokedReason = :reason "
            + "WHERE t.userId = :userId AND t.revoked = false")
    int revokeAllActiveByUserId(@Param("userId") Long userId, @Param("reason") String reason);

    /**
     * Removes all refresh tokens belonging to the specified user.
     * Called on logout to invalidate all sessions.
     *
     * @param userId the user whose tokens should be deleted
     */
    void deleteByUserId(Long userId);

    /**
     * Removes expired tokens from the database with one bulk {@code DELETE}.
     *
     * <p>Carries its own transaction: the scheduled {@code refresh_token_cleanup} job runs on a scheduler
     * thread with none, and a derived delete would fail there ("No EntityManager with actual transaction
     * available") as well as loading every expired row first.
     *
     * @param now the cutoff timestamp; all tokens expiring strictly before this will be removed
     * @return the number of tokens removed
     */
    @Modifying(clearAutomatically = true)
    @Transactional
    @Query("DELETE FROM RefreshTokenEntity t WHERE t.expiresAt < :now")
    long deleteAllByExpiresAtBefore(@Param("now") LocalDateTime now);
}
