package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.JwtProperties;
import com.gregochr.goldenhour.entity.RefreshRevocationReason;
import com.gregochr.goldenhour.entity.RefreshTokenEntity;
import com.gregochr.goldenhour.exception.InvalidCredentialsException;
import com.gregochr.goldenhour.model.AuthTokens;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import com.gregochr.goldenhour.service.CredentialChangeWriter.Change;
import com.gregochr.goldenhour.service.CredentialChangeWriter.VersionExpectation;
import com.gregochr.goldenhour.service.RenewalTestSupport.DrivenClock;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import static com.gregochr.goldenhour.service.RenewalTestSupport.START;
import static com.gregochr.goldenhour.service.RenewalTestSupport.insertToken;
import static com.gregochr.goldenhour.service.RenewalTestSupport.insertUser;
import static com.gregochr.goldenhour.service.RenewalTestSupport.local;
import static com.gregochr.goldenhour.service.RenewalTestSupport.rows;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.Mockito.mock;

/**
 * The renewal allowance, row by row: for each state of the presented token, its age, the state of its
 * replacement and of the account, the exact answer {@link AuthenticationService#refresh} gives and
 * exactly which refresh rows change.
 */
abstract class RenewalAllowanceStateCases {

    /** What the presented token looks like when it arrives. */
    enum Presented {
        LIVE, LIVE_EXPIRED, ROTATED, ROTATED_EXPIRED, ROTATED_NO_INSTANT, ROTATED_NO_LINK, SUPERSEDED,
        LOGGED_OUT, CREDENTIAL_CHANGE, REUSE, UNRECORDED
    }

    /** What the row that replaced a swapped token looks like. */
    enum Replacement {
        UNUSED, USED, LOGGED_OUT, SUPERSEDED, CREDENTIAL_CHANGE, REUSE, UNRECORDED, EXPIRED, DELETED, OTHER_USERS
    }

    /** What has happened to the account. */
    enum Account {
        ENABLED, DISABLED, CHANGED_BEFORE_ISSUE, CHANGED_AFTER_ISSUE
    }

    /** The answer, and with it the rows that change. */
    enum Answer {
        /** A new pair; the presented token's replacement moves to it and the old replacement is set aside. */
        ISSUED,
        /** An ordinary rotation of a live token. */
        ROTATED,
        /** Refused, nothing written. */
        REFUSED,
        /** Refused, and every session of the account ends. */
        SIGN_OUT
    }

    @Autowired
    private TokenIssuer issuer;
    @Autowired
    private RefreshFamilyRevoker revoker;
    @Autowired
    private CredentialChangeWriter writer;
    @Autowired
    private JwtService jwtService;
    @Autowired
    private JwtProperties jwtProperties;
    @Autowired
    private DrivenClock clock;
    @Autowired
    private AppUserRepository users;
    @Autowired
    private RefreshTokenRepository tokens;
    @Autowired
    private JdbcTemplate jdbc;

    private AuthenticationService service;
    private long userId;
    private long otherId;

    @BeforeEach
    void setUp() {
        clock.set(START);
        jwtProperties.setRefreshRenewalAllowanceSeconds(60);
        service = new AuthenticationService(users, tokens, jwtService, mock(PasswordEncoder.class),
                mock(AuthAttemptLimiter.class), mock(SignInFailureCounter.class), issuer,
                revoker, writer);
        userId = insertUser(jdbc, "reader", true);
        otherId = insertUser(jdbc, "other", true);
    }

    @AfterEach
    void clean() {
        jdbc.update("DELETE FROM refresh_token");
        jdbc.update("DELETE FROM app_user");
    }

    static Stream<Arguments> table() {
        List<Arguments> cases = new ArrayList<>();
        // The presented token's state, with an unused replacement, 10 s after the swap.
        cases.add(Arguments.of(Presented.LIVE, 10, Replacement.UNUSED, Account.ENABLED, Answer.ROTATED));
        cases.add(Arguments.of(Presented.LIVE_EXPIRED, 10, Replacement.UNUSED, Account.ENABLED, Answer.REFUSED));
        cases.add(Arguments.of(Presented.ROTATED, 10, Replacement.UNUSED, Account.ENABLED, Answer.ISSUED));
        for (Presented state : List.of(Presented.ROTATED_EXPIRED, Presented.ROTATED_NO_INSTANT,
                Presented.ROTATED_NO_LINK, Presented.SUPERSEDED, Presented.REUSE, Presented.UNRECORDED)) {
            cases.add(Arguments.of(state, 10, Replacement.UNUSED, Account.ENABLED, Answer.SIGN_OUT));
        }
        cases.add(Arguments.of(Presented.LOGGED_OUT, 10, Replacement.UNUSED, Account.ENABLED, Answer.REFUSED));
        cases.add(Arguments.of(Presented.CREDENTIAL_CHANGE, 10, Replacement.UNUSED, Account.ENABLED,
                Answer.REFUSED));
        // Every edge of the age.
        for (int age : new int[] {0, 1, 59, 60}) {
            cases.add(Arguments.of(Presented.ROTATED, age, Replacement.UNUSED, Account.ENABLED, Answer.ISSUED));
        }
        for (int age : new int[] {61, 3600, -1}) {
            cases.add(Arguments.of(Presented.ROTATED, age, Replacement.UNUSED, Account.ENABLED, Answer.SIGN_OUT));
        }
        // Every replacement that is not an unused one.
        for (Replacement next : Replacement.values()) {
            if (next != Replacement.UNUSED) {
                cases.add(Arguments.of(Presented.ROTATED, 10, next, Account.ENABLED, Answer.SIGN_OUT));
            }
        }
        // The account.
        cases.add(Arguments.of(Presented.ROTATED, 10, Replacement.UNUSED, Account.DISABLED, Answer.SIGN_OUT));
        cases.add(Arguments.of(Presented.ROTATED, 10, Replacement.UNUSED, Account.CHANGED_BEFORE_ISSUE,
                Answer.ISSUED));
        cases.add(Arguments.of(Presented.ROTATED, 61, Replacement.UNUSED, Account.CHANGED_AFTER_ISSUE,
                Answer.REFUSED));
        cases.add(Arguments.of(Presented.UNRECORDED, 10, Replacement.UNUSED, Account.CHANGED_AFTER_ISSUE,
                Answer.REFUSED));
        cases.add(Arguments.of(Presented.ROTATED, 10, Replacement.CREDENTIAL_CHANGE, Account.CHANGED_AFTER_ISSUE,
                Answer.REFUSED));
        cases.add(Arguments.of(Presented.LIVE, 10, Replacement.UNUSED, Account.DISABLED, Answer.REFUSED));
        return cases.stream();
    }

    @ParameterizedTest(name = "{0}, {1}s after the swap, replacement {2}, account {3} -> {4}")
    @MethodSource("table")
    void answersAndWritesExactlyThis(Presented presented, int age, Replacement replacement, Account account,
            Answer expected) {
        Instant now = START.plusSeconds(100_000);
        clock.set(now);
        // Issued 10 days ago, so it expires 20 days from now.
        LocalDateTime expiry = local(now).plusDays(20);
        RefreshTokenEntity next = replacementRow(replacement, local(now));
        RefreshTokenEntity row = presentedRow(presented, expiry, local(now), now.minusSeconds(age), next);
        insertToken(tokens, "other-device", userId, expiry, false, null);
        insertToken(tokens, "other-account", otherId, expiry, false, null);
        applyAccount(account, now);
        String raw = "raw";
        jdbc.update("UPDATE refresh_token SET token_hash = ? WHERE id = ?", jwtService.hashToken(raw), row.getId());
        Map<String, String> before = rows(jdbc);

        InvalidCredentialsException refusal = null;
        AuthTokens pair = null;
        try {
            pair = service.refresh(raw);
        } catch (InvalidCredentialsException ex) {
            refusal = ex;
        }

        Map<String, String> after = rows(jdbc);
        assertThat(version()).isEqualTo(expected == Answer.ISSUED ? 1L : 0L);
        if (pair != null) {
            assertThat(jwtService.extractCredentialsVersion(pair.accessToken())).isEqualTo(version());
        }
        switch (expected) {
            case ISSUED -> assertIssuedAgain(pair, raw, before, after, next);
            case ROTATED -> assertRotated(pair, raw, before, after, now);
            case REFUSED -> {
                assertThat(refusal).isNotNull();
                assertThat(after).isEqualTo(before);
            }
            default -> assertSignedOut(refusal, before, after);
        }
    }

    private void assertIssuedAgain(AuthTokens pair, String raw, Map<String, String> before,
            Map<String, String> after, RefreshTokenEntity next) {
        assertThat(pair).isNotNull();
        String newHash = jwtService.hashToken(pair.refreshToken());
        Long newId = jdbc.queryForObject("SELECT id FROM refresh_token WHERE token_hash = ?", Long.class, newHash);
        assertThat(after.keySet()).containsExactlyInAnyOrderElementsOf(
                Stream.concat(before.keySet().stream(), Stream.of(newHash)).toList());
        String presentedHash = jwtService.hashToken(raw);
        String presentedBefore = before.get(presentedHash);
        String[] fields = presentedBefore.split("\\|", -1);
        fields[3] = String.valueOf(newId);
        assertThat(after.get(presentedHash)).isEqualTo(String.join("|", fields));
        String[] superseded = before.get(next.getTokenHash()).split("\\|", -1);
        superseded[0] = "true";
        superseded[1] = "SUPERSEDED";
        assertThat(after.get(next.getTokenHash())).isEqualTo(String.join("|", superseded));
        assertThat(after.get(newHash)).startsWith("false|null|null|null|" + userId + "|");
        before.keySet().stream().filter(h -> !h.equals(presentedHash) && !h.equals(next.getTokenHash()))
                .forEach(h -> assertThat(after.get(h)).isEqualTo(before.get(h)));
    }

    private void assertRotated(AuthTokens pair, String raw, Map<String, String> before,
            Map<String, String> after, Instant now) {
        assertThat(pair).isNotNull();
        String newHash = jwtService.hashToken(pair.refreshToken());
        Long newId = jdbc.queryForObject("SELECT id FROM refresh_token WHERE token_hash = ?", Long.class, newHash);
        String presentedHash = jwtService.hashToken(raw);
        assertThat(jdbc.queryForObject("SELECT revoked_reason FROM refresh_token WHERE token_hash = ?",
                String.class, presentedHash)).isEqualTo("ROTATED");
        assertThat(jdbc.queryForObject("SELECT rotated_at FROM refresh_token WHERE token_hash = ?",
                Timestamp.class, presentedHash).toInstant()).isEqualTo(now);
        assertThat(jdbc.queryForObject("SELECT replaced_by_id FROM refresh_token WHERE token_hash = ?",
                Long.class, presentedHash)).isEqualTo(newId);
        before.keySet().stream().filter(h -> !h.equals(presentedHash))
                .forEach(h -> assertThat(after.get(h)).isEqualTo(before.get(h)));
        assertThat(after).hasSize(before.size() + 1);
    }

    private void assertSignedOut(InvalidCredentialsException refusal, Map<String, String> before,
            Map<String, String> after) {
        assertThat(refusal).isNotNull();
        assertThat(refusal.getMessage()).isEqualTo("Refresh token is invalid or expired");
        assertThat(after.keySet()).isEqualTo(before.keySet());
        before.forEach((hash, line) -> {
            String[] fields = line.split("\\|", -1);
            if (fields[0].equals("false") && fields[4].equals(String.valueOf(userId))) {
                fields[0] = "true";
                fields[1] = "REUSE";
            }
            assertThat(after.get(hash)).as(hash).isEqualTo(String.join("|", fields));
        });
    }

    private RefreshTokenEntity replacementRow(Replacement kind, LocalDateTime localNow) {
        LocalDateTime expiry = kind == Replacement.EXPIRED ? localNow.minusSeconds(1) : localNow.plusDays(30);
        boolean revoked = kind != Replacement.UNUSED && kind != Replacement.EXPIRED
                && kind != Replacement.DELETED && kind != Replacement.OTHER_USERS;
        RefreshRevocationReason reason = switch (kind) {
            case USED -> RefreshRevocationReason.ROTATED;
            case LOGGED_OUT -> RefreshRevocationReason.LOGGED_OUT;
            case SUPERSEDED -> RefreshRevocationReason.SUPERSEDED;
            case CREDENTIAL_CHANGE -> RefreshRevocationReason.CREDENTIAL_CHANGE;
            case REUSE -> RefreshRevocationReason.REUSE;
            default -> null;
        };
        long owner = kind == Replacement.OTHER_USERS ? otherId : userId;
        RefreshTokenEntity row = insertToken(tokens, "replacement", owner, expiry, revoked, reason);
        if (kind == Replacement.DELETED) {
            jdbc.update("DELETE FROM refresh_token WHERE id = ?", row.getId());
        }
        return row;
    }

    private RefreshTokenEntity presentedRow(Presented kind, LocalDateTime expiry, LocalDateTime localNow,
            Instant swappedAt, RefreshTokenEntity next) {
        boolean revoked = kind != Presented.LIVE && kind != Presented.LIVE_EXPIRED;
        boolean expired = kind == Presented.LIVE_EXPIRED || kind == Presented.ROTATED_EXPIRED;
        RefreshRevocationReason reason = switch (kind) {
            case ROTATED, ROTATED_EXPIRED, ROTATED_NO_INSTANT, ROTATED_NO_LINK -> RefreshRevocationReason.ROTATED;
            case SUPERSEDED -> RefreshRevocationReason.SUPERSEDED;
            case LOGGED_OUT -> RefreshRevocationReason.LOGGED_OUT;
            case CREDENTIAL_CHANGE -> RefreshRevocationReason.CREDENTIAL_CHANGE;
            case REUSE -> RefreshRevocationReason.REUSE;
            default -> null;
        };
        RefreshTokenEntity row = insertToken(tokens, "presented", userId,
                expired ? localNow.minusSeconds(1) : expiry, revoked, reason);
        if (revoked) {
            row.setRotatedAt(kind == Presented.ROTATED_NO_INSTANT ? null : swappedAt);
            row.setReplacedById(kind == Presented.ROTATED_NO_LINK ? null : next.getId());
            tokens.save(row);
        }
        return row;
    }

    private void applyAccount(Account account, Instant now) {
        switch (account) {
            case DISABLED -> jdbc.update("UPDATE app_user SET enabled = FALSE WHERE id = ?", userId);
            // The presented token was issued 10 days before now.
            case CHANGED_BEFORE_ISSUE -> stampChange(now.minus(Duration.ofDays(20)));
            case CHANGED_AFTER_ISSUE -> stampChange(now.minusSeconds(1));
            default -> {
            }
        }
    }

    private void stampChange(Instant at) {
        jdbc.update("UPDATE app_user SET credentials_changed_at = ? WHERE id = ?", Timestamp.from(at), userId);
    }

    @ParameterizedTest(name = "allowance {0}s, {1}s after the swap -> {2}")
    @CsvSource({"0, 0, false", "1, 1, true", "1, 2, false", "300, 300, true", "300, 301, false"})
    void theConfiguredAllowanceIsTheEdge(int allowance, int age, boolean renewed) {
        jwtProperties.setRefreshRenewalAllowanceSeconds(allowance);
        String raw = login();
        service.refresh(raw);
        clock.advance(Duration.ofSeconds(age));

        InvalidCredentialsException refusal = catchThrowableOfType(InvalidCredentialsException.class,
                () -> service.refresh(raw));

        assertThat(refusal == null).isEqualTo(renewed);
        assertThat(activeCount()).isEqualTo(renewed ? 1 : 0);
    }

    @Test
    @DisplayName("the link moves on: each retry inside the window sets the last unused pair aside, and the "
            + "window is counted from the FIRST swap, never extended")
    void retriesMoveTheLinkButNotTheWindow() {
        String raw = login();
        AuthTokens first = service.refresh(raw);
        clock.advance(Duration.ofSeconds(30));
        AuthTokens second = service.refresh(raw);
        clock.advance(Duration.ofSeconds(30));
        AuthTokens third = service.refresh(raw);

        assertThat(activeCount()).isEqualTo(1);
        assertThat(third.refreshToken()).isNotIn(first.refreshToken(), second.refreshToken());
        assertThat(jdbc.queryForObject("SELECT rotated_at FROM refresh_token WHERE token_hash = ?",
                Timestamp.class, jwtService.hashToken(raw)).toInstant()).isEqualTo(START);
        clock.advance(Duration.ofSeconds(1));
        assertThat(catchThrowableOfType(InvalidCredentialsException.class, () -> service.refresh(raw)))
                .isNotNull();
        assertThat(activeCount()).isZero();
    }

    @Test
    @DisplayName("a set-aside replacement that is presented afterwards ends every session")
    void aSetAsideReplacementIsReuse() {
        String raw = login();
        AuthTokens first = service.refresh(raw);
        AuthTokens second = service.refresh(raw);

        assertThat(catchThrowableOfType(InvalidCredentialsException.class,
                () -> service.refresh(first.refreshToken()))).isNotNull();
        assertThat(catchThrowableOfType(InvalidCredentialsException.class,
                () -> service.refresh(second.refreshToken()))).isNotNull();
        assertThat(activeCount()).isZero();
    }

    @Test
    @DisplayName("an expired-row clean-up never removes a link that can still be renewed, and removes old rows")
    void cleanupLeavesRenewableLinks() {
        insertToken(tokens, "old", userId, local(START).minusSeconds(1), true, RefreshRevocationReason.ROTATED);
        String raw = login();
        service.refresh(raw);
        clock.advance(Duration.ofSeconds(60));

        assertThat(tokens.deleteAllByExpiresAtBefore(local(clock.instant()))).isEqualTo(1L);

        service.refresh(raw);
        assertThat(activeCount()).isEqualTo(1);
    }

    @ParameterizedTest(name = "sign-out with the swapped token, principal {0}, {1}s after -> {2} active, version {3}")
    @CsvSource({"reader, 10, 0, 1", ", 10, 0, 1", "reader, 60, 0, 1", ", 61, 1, 0", "other, 10, 1, 0"})
    void signOutLeavesNothingRenewableBehind(String principal, int age, int active, long version) {
        String raw = login();
        service.refresh(raw);
        clock.advance(Duration.ofSeconds(age));

        service.logout(raw, principal);

        assertThat(activeCount()).isEqualTo(active);
        assertThat(jdbc.queryForObject("SELECT credentials_version FROM app_user WHERE id = ?", Long.class,
                userId)).isEqualTo(version);
        if (active == 0) {
            assertThat(jdbc.queryForList("SELECT revoked_reason FROM refresh_token WHERE user_id = ? "
                    + "ORDER BY id", String.class, userId)).containsExactly("LOGGED_OUT", "LOGGED_OUT");
        }
    }

    @Test
    @DisplayName("an anonymous sign-out raises the version once, however often the swapped token is sent")
    void aRepeatedAnonymousSignOutRaisesTheVersionOnce() {
        String raw = login();
        service.refresh(raw);

        service.logout(raw, null);
        service.logout(raw, null);

        assertThat(version()).isEqualTo(1L);
    }

    @ParameterizedTest(name = "signed out with the swapped token (principal {0}), sent again {1}s on: only refused")
    @CsvSource({"reader, 0", "reader, 61", ", 0", ", 61"})
    void theSwappedTokenIsOnlyRefusedAfterItsSignOut(String principal, int later) {
        String raw = login();
        service.refresh(raw);
        insertToken(tokens, "other-device", userId, local(START).plusDays(30), false, null);
        service.logout(raw, principal);
        long after = version();
        clock.advance(Duration.ofSeconds(later));

        assertThat(catchThrowableOfType(InvalidCredentialsException.class, () -> service.refresh(raw))).isNotNull();

        assertThat(activeCount()).isEqualTo(1);
        assertThat(version()).isEqualTo(after);
    }

    @Test
    @DisplayName("a sign-out with a token whose replacement is already used leaves it as reuse: every session ends")
    void aSignOutWithNothingToEndLeavesReuseAsReuse() {
        String raw = login();
        service.refresh(service.refresh(raw).refreshToken());
        service.logout(raw, null);
        assertThat(activeCount()).isEqualTo(1);

        assertThat(catchThrowableOfType(InvalidCredentialsException.class, () -> service.refresh(raw))).isNotNull();

        assertThat(activeCount()).isZero();
    }

    @Test
    @DisplayName("ending a renewal for one account leaves another account's link alone")
    void endingARenewalIsBoundToTheAccount() {
        String raw = login();
        service.refresh(raw);

        assertThat(issuer.endRenewal(jwtService.hashToken(raw), otherId)).isFalse();

        assertThat(activeCount()).isEqualTo(1);
        assertThat(issuer.endRenewal(jwtService.hashToken(raw), userId)).isTrue();
        assertThat(issuer.endRenewal(jwtService.hashToken(raw), userId)).isFalse();
        assertThat(activeCount()).isZero();
        assertThat(version()).isZero();
    }

    @Test
    @DisplayName("after a sign-out the signed-out token is refused without ending the other devices' sessions")
    void aSignedOutTokenDoesNotSignOtherDevicesOut() {
        String mine = login();
        insertToken(tokens, "other-device", userId, local(START).plusDays(30), false, null);
        service.logout(mine, null);
        service.logout(mine, null);

        assertThat(catchThrowableOfType(InvalidCredentialsException.class, () -> service.refresh(mine)))
                .isNotNull();

        assertThat(jdbc.queryForObject("SELECT revoked FROM refresh_token WHERE token_hash = 'other-device'",
                Boolean.class)).isFalse();
    }

    @ParameterizedTest(name = "{0} during the window: refused, and no new pair")
    @CsvSource({"changePassword", "resetRedemption", "adminTemporaryPassword", "disable"})
    void aCredentialChangeDuringTheWindowRefusesAndSignsNobodyElseOut(String kind) {
        String raw = login();
        service.refresh(raw);
        clock.advance(Duration.ofSeconds(5));
        Change change = switch (kind) {
            case "changePassword" -> Change.changePassword();
            case "resetRedemption" -> Change.resetRedemption();
            case "adminTemporaryPassword" -> Change.adminTemporaryPassword();
            default -> Change.disable();
        };
        writer.apply(userId, "disable".equals(kind) ? null : "new-hash", change, VersionExpectation.trusted());
        insertToken(tokens, "fresh-device", userId, local(START).plusDays(30), false, null);

        assertThat(catchThrowableOfType(InvalidCredentialsException.class, () -> service.refresh(raw)))
                .isNotNull();

        assertThat(activeCount()).isEqualTo(1);
        assertThat(jdbc.queryForList("SELECT revoked_reason FROM refresh_token WHERE user_id = ? "
                + "AND token_hash <> 'fresh-device' ORDER BY id", String.class, userId))
                .containsExactly("ROTATED", "CREDENTIAL_CHANGE");
    }

    @Test
    @DisplayName("a deleted account is refused")
    void aDeletedAccountIsRefused() {
        String raw = login();
        service.refresh(raw);
        jdbc.update("DELETE FROM refresh_token WHERE user_id = ?", userId);
        jdbc.update("DELETE FROM app_user WHERE id = ?", userId);

        assertThat(catchThrowableOfType(InvalidCredentialsException.class, () -> service.refresh(raw)))
                .isNotNull();
    }

    private long version() {
        return jdbc.queryForObject("SELECT credentials_version FROM app_user WHERE id = ?", Long.class, userId);
    }

    private String login() {
        return issuer.issue(userId, "hash").refreshToken();
    }

    private int activeCount() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM refresh_token WHERE user_id = ? AND revoked = FALSE",
                Integer.class, userId);
    }
}
