package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.github.benmanes.caffeine.cache.Ticker;
import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.exception.InvalidCredentialsException;
import com.gregochr.goldenhour.exception.TooManyAttemptsException;
import com.gregochr.goldenhour.model.AuthTokens;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import jakarta.annotation.PostConstruct;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.doCallRealMethod;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * The steps {@link AuthenticationService#login(String, String, boolean)} takes, in order: what is asked of
 * the repository, the limiter and the password encoder on each path, what is thrown and what is logged.
 * The limiter is the real one on a hand-moved ticker, so the window edges are the real ones.
 */
@ExtendWith(MockitoExtension.class)
class AuthenticationServiceLoginStepsTest {

    private static final String TYPED = "open sesame";
    private static final String WRONG = "wrong words";
    private static final String STORED = "stored-words";
    private static final String OTHER_STORED = "other-stored-words";
    private static final String DUMMY_SOURCE = "not-a-real-password";
    private static final String DUMMY = "dummy-stored-words";
    private static final String ADDRESS = "Reader@Example.com";
    private static final String BAD = "Invalid username or password";
    private static final String DISABLED = "Account is disabled";
    private static final String LOCKED = "Too many failed sign-ins";
    private static final String BUDGET = "Fallback sign-in budget spent";
    private static final String FALLBACK_1 = "fallback:login:user:1";
    private static final String FALLBACK_7 = "fallback:login:user:7";
    private static final AuthAttemptLimiter.Window QUARTER = AuthAttemptLimiter.Window.QUARTER_HOUR;

    private final AtomicLong nanos = new AtomicLong();
    private final Ticker ticker = nanos::get;
    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();

    @Mock
    private AppUserRepository users;
    @Mock
    private RefreshTokenRepository refreshTokens;
    @Mock
    private JwtService jwtService;
    @Mock
    private PasswordEncoder encoder;
    @Mock
    private TokenIssuer tokenIssuer;
    @Mock
    private RefreshFamilyRevoker familyRevoker;
    @Mock
    private CredentialChangeWriter writer;

    private AuthAttemptLimiter limiter;
    private SignInFailureCounter signIns;
    private AuthenticationService service;

    @BeforeEach
    void setUp() {
        limiter = spy(new AuthAttemptLimiter(ticker));
        signIns = spy(new SignInFailureCounter(ticker, SignInFailureCounter.MAX_NAMES));
        service = new AuthenticationService(users, refreshTokens, jwtService, encoder, limiter, signIns, tokenIssuer,
                familyRevoker, writer);
        appender.start();
        serviceLogger().addAppender(appender);
    }

    @AfterEach
    void detach() {
        serviceLogger().detachAppender(appender);
    }

    private static Logger serviceLogger() {
        return (Logger) LoggerFactory.getLogger(AuthenticationService.class);
    }

    private List<String> logged() {
        return appender.list.stream()
                .map(event -> event.getLevel() + " " + event.getFormattedMessage())
                .toList();
    }

    private static AppUserEntity account(long id, String username, String stored, boolean enabled) {
        return AppUserEntity.builder()
                .id(id).username(username).password(stored).role(UserRole.PRO_USER).enabled(enabled).build();
    }

    private AppUserEntity knownAdmin(String stored, boolean enabled) {
        AppUserEntity admin = account(1L, "admin", stored, enabled);
        when(users.findByUsername("admin")).thenReturn(Optional.of(admin));
        return admin;
    }

    /** An account named like an address (id 1) and the other account that owns that address (id 7). */
    private List<AppUserEntity> twoAccounts(boolean namedEnabled) {
        AppUserEntity named = account(1L, ADDRESS, STORED, namedEnabled);
        AppUserEntity owner = account(7L, "reader", OTHER_STORED, true);
        when(users.findByUsername(ADDRESS)).thenReturn(Optional.of(named));
        when(users.findByEmail(ADDRESS)).thenReturn(Optional.of(owner));
        return List.of(named, owner);
    }

    private void dummyEncodes() {
        when(encoder.encode(DUMMY_SOURCE)).thenReturn(DUMMY);
    }

    private AuthTokens issuing(AppUserEntity who) {
        AuthTokens tokens = new AuthTokens("access", "refresh", Instant.parse("2026-07-16T10:00:00Z"),
                Instant.parse("2026-08-16T10:00:00Z"), who.getUsername(), who.getRole().name(), false, false, null);
        when(tokenIssuer.issue(who.getId(), who.getPassword())).thenReturn(tokens);
        return tokens;
    }

    private void refused(String identifier, String password, boolean fallback, Class<?> type, String message) {
        assertThatThrownBy(() -> service.login(identifier, password, fallback))
                .isExactlyInstanceOf(type)
                .hasMessage(message);
    }

    private void badCredentials(String identifier, String password) {
        refused(identifier, password, false, InvalidCredentialsException.class, BAD);
    }

    private void failTimes(String identifier, int times) {
        for (int i = 0; i < times; i++) {
            badCredentials(identifier, WRONG);
        }
    }

    private static String nameKey(String name) {
        return SignInFailureCounter.nameKey(name);
    }

    /** Fails ten sign-ins for an account, which is the limit. */
    private void lock(long id) {
        for (int i = 0; i < 10; i++) {
            signIns.takeForAccount(id, 10).orElseThrow().settle(true);
        }
        clearInvocations(signIns);
    }

    /** How many places an account still has: ten less its counted failures and attempts in progress. */
    private int placesLeft(long id) {
        return SignInPlaces.left(() -> signIns.takeForAccount(id, 10));
    }

    private void nothingElseWasAsked() {
        verifyNoMoreInteractions(users, limiter, signIns, encoder, tokenIssuer);
        verifyNoInteractions(refreshTokens, jwtService, familyRevoker, writer);
    }

    private void stamped(InOrder order, long id, LocalDateTime before) {
        ArgumentCaptor<LocalDateTime> at = ArgumentCaptor.forClass(LocalDateTime.class);
        order.verify(users).touchLastActiveAt(eq(id), at.capture());
        assertThat(at.getValue()).isBetween(before, LocalDateTime.now());
    }

    @Test
    @DisplayName("a good sign-in: look up, lock check, one comparison, stamp, issue, one INFO line")
    void goodSignIn() {
        AppUserEntity admin = knownAdmin(STORED, true);
        when(encoder.matches(TYPED, STORED)).thenReturn(true);
        AuthTokens expected = issuing(admin);
        LocalDateTime before = LocalDateTime.now();

        assertThat(service.login("admin", TYPED, false)).isSameAs(expected);

        InOrder order = inOrder(users, limiter, signIns, encoder, tokenIssuer);
        order.verify(users).findByUsername("admin");
        order.verify(signIns).takeForAccount(1L, 10);
        order.verify(encoder).matches(TYPED, STORED);
        stamped(order, 1L, before);
        order.verify(tokenIssuer).issue(1L, STORED);
        nothingElseWasAsked();
        assertThat(logged()).containsExactly("INFO Login: user='admin' role=PRO_USER");
    }

    @Test
    @DisplayName("a wrong password: one comparison, one failure, one WARN line")
    void wrongPassword() {
        knownAdmin(STORED, true);

        badCredentials("admin", WRONG);

        InOrder order = inOrder(users, signIns, encoder);
        order.verify(users).findByUsername("admin");
        order.verify(signIns).takeForAccount(1L, 10);
        order.verify(encoder).matches(WRONG, STORED);
        nothingElseWasAsked();
        assertThat(logged()).containsExactly("WARN Login failed: user id 1 — bad credentials");
        assertThat(placesLeft(1L)).isEqualTo(9);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"ghost", "   ", "ADMIN", " admin "})
    @DisplayName("an unknown name, as typed: its name takes a place and one dummy comparison runs")
    void unknownName(String name) {
        dummyEncodes();

        badCredentials(name, TYPED);

        InOrder order = inOrder(users, signIns, encoder);
        order.verify(users).findByUsername(name);
        order.verify(signIns).takeForName(nameKey(name), 10);
        order.verify(encoder).encode(DUMMY_SOURCE);
        order.verify(encoder).matches(TYPED, DUMMY);
        nothingElseWasAsked();
        assertThat(logged())
                .containsExactly("WARN Login failed: name " + nameKey(name).substring(0, 8) + " — bad credentials");
    }

    @Test
    @DisplayName("an unknown address is looked up trimmed and lower-cased, then one dummy comparison")
    void unknownAddress() {
        dummyEncodes();
        when(users.findActiveByEmailLower("no one@here")).thenReturn(List.of());

        badCredentials(" No One@Here ", TYPED);

        InOrder order = inOrder(users, signIns, encoder);
        order.verify(users).findByUsername(" No One@Here ");
        order.verify(users).findByEmail("No One@Here");
        order.verify(users).findActiveByEmailLower("no one@here");
        order.verify(signIns).takeForName(nameKey(" No One@Here "), 10);
        order.verify(encoder).encode(DUMMY_SOURCE);
        order.verify(encoder).matches(TYPED, DUMMY);
        nothingElseWasAsked();
    }

    @Test
    @DisplayName("an unknown name on the fallback path takes the name's budget")
    void unknownNameOnFallback() {
        dummyEncodes();
        String budget = "fallback:login:name:" + nameKey("ghost");

        refused("ghost", TYPED, true, InvalidCredentialsException.class, BAD);

        verify(users).findByUsername("ghost");
        verify(encoder).encode(DUMMY_SOURCE);
        verify(encoder).matches(TYPED, DUMMY);
        verify(signIns).takeForName(nameKey("ghost"), 10);
        verify(limiter).tryAcquire(budget, 5, QUARTER);
        nothingElseWasAsked();
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   "})
    @DisplayName("a null, empty or blank password reaches the encoder as typed, known name or not")
    void oddPasswords(String password) {
        knownAdmin(STORED, true);
        dummyEncodes();

        badCredentials("admin", password);
        badCredentials("ghost", password);

        verify(users).findByUsername("admin");
        verify(users).findByUsername("ghost");
        verify(signIns).takeForAccount(1L, 10);
        verify(signIns).takeForName(nameKey("ghost"), 10);
        verify(encoder).matches(password, STORED);
        verify(encoder).encode(DUMMY_SOURCE);
        verify(encoder).matches(password, DUMMY);
        nothingElseWasAsked();
        assertThat(placesLeft(1L)).isEqualTo(9);
    }

    @Test
    @DisplayName("a very long name and password pass through whole; neither name reaches the log")
    void veryLongValues() {
        String name = "n".repeat(5_000);
        String password = "p".repeat(5_000);
        dummyEncodes();

        badCredentials(name, password);
        badCredentials("fake\r\nLogin: user='admin'", password);

        verify(users).findByUsername(name);
        verify(users).findByUsername("fake\r\nLogin: user='admin'");
        verify(signIns).takeForName(nameKey(name), 10);
        verify(signIns).takeForName(nameKey("fake\r\nLogin: user='admin'"), 10);
        verify(encoder).encode(DUMMY_SOURCE);
        verify(encoder, times(2)).matches(password, DUMMY);
        nothingElseWasAsked();
        assertThat(logged()).containsExactly(
                "WARN Login failed: name " + nameKey(name).substring(0, 8) + " — bad credentials",
                "WARN Login failed: name " + nameKey("fake\r\nLogin: user='admin'").substring(0, 8)
                        + " — bad credentials");
    }

    @Test
    @DisplayName("a disabled account with the right password says so, records nothing and never locks")
    void disabledRightPassword() {
        knownAdmin(STORED, false);
        when(encoder.matches(TYPED, STORED)).thenReturn(true);

        for (int i = 0; i < 11; i++) {
            refused("admin", TYPED, false, InvalidCredentialsException.class, DISABLED);
        }

        verify(users, times(11)).findByUsername("admin");
        verify(signIns, times(11)).takeForAccount(1L, 10);
        verify(encoder, times(11)).matches(TYPED, STORED);
        nothingElseWasAsked();
        assertThat(placesLeft(1L)).isEqualTo(10);
        assertThat(logged()).hasSize(11)
                .containsOnly("WARN Login failed: user id 1 — account disabled");
    }

    @Test
    @DisplayName("a disabled account with a wrong password says only bad credentials, and counts it")
    void disabledWrongPassword() {
        knownAdmin(STORED, false);

        badCredentials("admin", WRONG);

        verify(users).findByUsername("admin");
        verify(signIns).takeForAccount(1L, 10);
        verify(encoder).matches(WRONG, STORED);
        nothingElseWasAsked();
        assertThat(placesLeft(1L)).isEqualTo(9);
        assertThat(logged()).containsExactly("WARN Login failed: user id 1 — bad credentials");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "!", "!switched-off"})
    @DisplayName("a stored value no password can match: the real comparison, then the dummy, then the failure")
    void neverValidStoredValue(String stored) {
        knownAdmin(stored, true);
        dummyEncodes();

        badCredentials("admin", TYPED);

        InOrder order = inOrder(users, signIns, encoder);
        order.verify(users).findByUsername("admin");
        order.verify(signIns).takeForAccount(1L, 10);
        order.verify(encoder).matches(TYPED, stored);
        order.verify(encoder).encode(DUMMY_SOURCE);
        order.verify(encoder).matches(TYPED, DUMMY);
        nothingElseWasAsked();
        assertThat(placesLeft(1L)).isEqualTo(9);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"stored!"})
    @DisplayName("only an empty or !-prefixed stored value spends the extra comparison")
    void ordinaryStoredValue(String stored) {
        knownAdmin(stored, true);

        badCredentials("admin", TYPED);

        verify(users).findByUsername("admin");
        verify(signIns).takeForAccount(1L, 10);
        verify(encoder).matches(TYPED, stored);
        nothingElseWasAsked();
        assertThat(placesLeft(1L)).isEqualTo(9);
    }

    @Test
    @DisplayName("the lock begins at the tenth failure and refuses before any comparison, right or wrong")
    void lockBeginsAtTen() {
        knownAdmin(STORED, true);
        failTimes("admin", 10);
        clearInvocations(users, limiter, signIns, encoder);
        appender.list.clear();

        refused("admin", TYPED, false, TooManyAttemptsException.class, LOCKED);
        refused("admin", WRONG, true, TooManyAttemptsException.class, LOCKED);

        verify(users, times(2)).findByUsername("admin");
        verify(signIns, times(2)).takeForAccount(1L, 10);
        nothingElseWasAsked();
        String line = "INFO Login: skipping user id 1: failed-sign-in limit reached";
        assertThat(logged()).containsExactly(line, line);
    }

    @Test
    @DisplayName("the window runs from the first failure, holds to its last nanosecond and then opens")
    void lockRunsOutAtTheEdge() {
        AppUserEntity admin = knownAdmin(STORED, true);
        long window = Duration.ofMinutes(15).toNanos();
        failTimes("admin", 1);
        nanos.set(window - 1_000_000_000L);
        failTimes("admin", 9);

        nanos.set(window - 1);
        refused("admin", TYPED, false, TooManyAttemptsException.class, LOCKED);

        nanos.set(window);
        when(encoder.matches(TYPED, STORED)).thenReturn(true);
        AuthTokens expected = issuing(admin);
        assertThat(service.login("admin", TYPED, false)).isSameAs(expected);
    }

    @Test
    @DisplayName("a success clears nothing: nine failures, a success, one more failure, locked")
    void successDoesNotResetTheCount() {
        AppUserEntity admin = knownAdmin(STORED, true);
        when(encoder.matches(TYPED, STORED)).thenReturn(true);
        when(encoder.matches(WRONG, STORED)).thenReturn(false);
        issuing(admin);
        failTimes("admin", 9);

        service.login("admin", TYPED);
        failTimes("admin", 1);

        refused("admin", TYPED, false, TooManyAttemptsException.class, LOCKED);
    }

    @Test
    @DisplayName("after the window the count starts again from nothing")
    void countStartsAgain() {
        knownAdmin(STORED, true);
        failTimes("admin", 10);
        nanos.set(Duration.ofMinutes(15).toNanos());

        failTimes("admin", 10);

        refused("admin", WRONG, false, TooManyAttemptsException.class, LOCKED);
    }

    @Test
    @DisplayName("the fallback admits five whatever their outcome; the sixth is refused before any comparison")
    void fallbackBudget() {
        AppUserEntity admin = knownAdmin(STORED, true);
        when(encoder.matches(TYPED, STORED)).thenReturn(true);
        issuing(admin);
        for (int i = 0; i < 5; i++) {
            service.login("admin", TYPED, true);
        }
        clearInvocations(users, limiter, signIns, encoder, tokenIssuer);
        appender.list.clear();

        refused("admin", TYPED, true, TooManyAttemptsException.class, BUDGET);

        InOrder order = inOrder(users, signIns, limiter);
        order.verify(users).findByUsername("admin");
        order.verify(signIns).takeForAccount(1L, 10);
        order.verify(limiter).tryAcquire(FALLBACK_1, 5, QUARTER);
        nothingElseWasAsked();
        assertThat(logged()).containsExactly("INFO Login refused: fallback attempt budget spent for user id 1");
    }

    @Test
    @DisplayName("two accounts, a good sign-in by the second: the order of every step, two log lines")
    void twoAccountsSecondSignsIn() {
        List<AppUserEntity> accounts = twoAccounts(true);
        when(encoder.matches(TYPED, STORED)).thenReturn(false);
        when(encoder.matches(TYPED, OTHER_STORED)).thenReturn(true);
        AuthTokens expected = issuing(accounts.get(1));
        LocalDateTime before = LocalDateTime.now();

        assertThat(service.login(ADDRESS, TYPED, true)).isSameAs(expected);

        InOrder order = inOrder(users, limiter, signIns, encoder, tokenIssuer);
        order.verify(users).findByUsername(ADDRESS);
        order.verify(users).findByEmail(ADDRESS);
        order.verify(signIns).takeForAccount(1L, 10);
        order.verify(signIns).takeForAccount(7L, 10);
        order.verify(limiter).tryAcquire(FALLBACK_1, 5, QUARTER);
        order.verify(limiter).tryAcquire(FALLBACK_7, 5, QUARTER);
        order.verify(encoder).matches(TYPED, STORED);
        order.verify(encoder).matches(TYPED, OTHER_STORED);
        stamped(order, 7L, before);
        order.verify(tokenIssuer).issue(7L, OTHER_STORED);
        nothingElseWasAsked();
        assertThat(logged()).containsExactly(
                "WARN Login identifier is user id 1's username and user id 7's email",
                "INFO Login: user='reader' role=PRO_USER");
    }

    @Test
    @DisplayName("two accounts, the first locked, fallback: BOTH budgets are still taken, one comparison")
    void lockedAccountStillSpendsItsFallbackBudget() {
        List<AppUserEntity> accounts = twoAccounts(true);
        lock(1L);
        when(encoder.matches(TYPED, OTHER_STORED)).thenReturn(true);
        issuing(accounts.get(1));

        service.login(ADDRESS, TYPED, true);

        InOrder order = inOrder(signIns, limiter, encoder);
        order.verify(signIns).takeForAccount(1L, 10);
        order.verify(signIns).takeForAccount(7L, 10);
        order.verify(limiter).tryAcquire(FALLBACK_1, 5, QUARTER);
        order.verify(limiter).tryAcquire(FALLBACK_7, 5, QUARTER);
        order.verify(encoder).matches(TYPED, OTHER_STORED);
        verifyNoMoreInteractions(signIns, limiter, encoder);
    }

    @Test
    @DisplayName("two accounts, the first budget spent: refused at once, the second budget untouched")
    void firstBudgetSpentStopsThere() {
        twoAccounts(true);
        for (int i = 0; i < 5; i++) {
            limiter.tryAcquire(FALLBACK_1, 5, QUARTER);
        }
        clearInvocations(limiter);

        refused(ADDRESS, TYPED, true, TooManyAttemptsException.class, BUDGET);

        verify(signIns).takeForAccount(1L, 10);
        verify(signIns).takeForAccount(7L, 10);
        verify(limiter).tryAcquire(FALLBACK_1, 5, QUARTER);
        verifyNoMoreInteractions(limiter, signIns);
        assertThat(placesLeft(1L)).isEqualTo(10);
        assertThat(placesLeft(7L)).isEqualTo(10);
        verifyNoInteractions(encoder, tokenIssuer);
    }

    @Test
    @DisplayName("the first account right but disabled, the second wrong: disabled, and the wrong one counted")
    void firstDisabledSecondWrong() {
        twoAccounts(false);
        when(encoder.matches(TYPED, STORED)).thenReturn(true);
        when(encoder.matches(TYPED, OTHER_STORED)).thenReturn(false);

        refused(ADDRESS, TYPED, false, InvalidCredentialsException.class, DISABLED);

        InOrder order = inOrder(signIns, encoder);
        order.verify(signIns).takeForAccount(1L, 10);
        order.verify(signIns).takeForAccount(7L, 10);
        order.verify(encoder).matches(TYPED, STORED);
        order.verify(encoder).matches(TYPED, OTHER_STORED);
        verifyNoMoreInteractions(encoder, signIns);
        verifyNoInteractions(limiter);
        assertThat(placesLeft(1L)).isEqualTo(10);
        assertThat(placesLeft(7L)).isEqualTo(9);
    }

    @Test
    @DisplayName("two accounts, both never-valid: comparison and dummy for each, then both failures")
    void bothNeverValid() {
        AppUserEntity first = account(1L, ADDRESS, "!off", true);
        AppUserEntity second = account(7L, "reader", "!gone", true);
        when(users.findByUsername(ADDRESS)).thenReturn(Optional.of(first));
        when(users.findByEmail(ADDRESS)).thenReturn(Optional.of(second));
        dummyEncodes();

        badCredentials(ADDRESS, TYPED);

        InOrder order = inOrder(signIns, encoder);
        order.verify(signIns).takeForAccount(1L, 10);
        order.verify(signIns).takeForAccount(7L, 10);
        order.verify(encoder).matches(TYPED, "!off");
        order.verify(encoder).encode(DUMMY_SOURCE);
        order.verify(encoder).matches(TYPED, DUMMY);
        order.verify(encoder).matches(TYPED, "!gone");
        order.verify(encoder).matches(TYPED, DUMMY);
        verifyNoMoreInteractions(encoder);
        assertThat(placesLeft(1L)).isEqualTo(9);
        assertThat(placesLeft(7L)).isEqualTo(9);
    }

    @Test
    @DisplayName("a stored name carrying line breaks is flattened in the sign-in line")
    void storedNameIsSanitisedInTheSignInLine() {
        AppUserEntity odd = account(1L, "odd\r\nname", STORED, true);
        when(users.findByUsername("odd")).thenReturn(Optional.of(odd));
        when(encoder.matches(TYPED, STORED)).thenReturn(true);
        issuing(odd);

        service.login("odd", TYPED);

        assertThat(logged()).containsExactly("INFO Login: user='odd__name' role=PRO_USER");
    }

    @Test
    @DisplayName("a typed identifier with line breaks reaches no line: both refusal-path WARN lines carry ids")
    void typedIdentifierIsNotInTheWarnLines() {
        String typed = "Reader\r\n@Example.com";
        when(users.findByUsername(typed)).thenReturn(Optional.of(account(1L, typed, STORED, false)));
        when(users.findByEmail(typed)).thenReturn(Optional.of(account(7L, "reader", OTHER_STORED, true)));
        when(encoder.matches(TYPED, STORED)).thenReturn(true);
        when(encoder.matches(TYPED, OTHER_STORED)).thenReturn(false);

        refused(typed, TYPED, false, InvalidCredentialsException.class, DISABLED);

        assertThat(logged()).containsExactly(
                "WARN Login identifier is user id 1's username and user id 7's email",
                "WARN Login failed: user id 1, user id 7 — account disabled");
    }

    @Test
    @DisplayName("if taking the second account's place throws, the first is given back")
    void secondPlaceThrows() {
        twoAccounts(true);
        doCallRealMethod().when(signIns).takeForAccount(1L, 10);
        doThrow(new IllegalStateException("counter unavailable")).when(signIns).takeForAccount(7L, 10);

        refused(ADDRESS, TYPED, false, IllegalStateException.class, "counter unavailable");

        assertThat(placesLeft(1L)).isEqualTo(10);
        verifyNoInteractions(encoder);
    }

    static Stream<Arguments> loggedRefusals() {
        return Stream.of(
                Arguments.of("Typed-Secret-1", 11, false),
                Arguments.of("Typed-Secret-2", 6, true),
                Arguments.of("Typed.Secret@Three.example", 11, false),
                Arguments.of("Typed.Secret@Four.example", 6, true));
    }

    @ParameterizedTest
    @MethodSource("loggedRefusals")
    @DisplayName("a name with no account is logged by the start of its key, never as typed, on every refusal")
    void typedNameNeverLogged(String typed, int attempts, boolean fallback) {
        dummyEncodes();

        for (int i = 0; i < attempts; i++) {
            assertThatThrownBy(() -> service.login(typed, WRONG, fallback)).isInstanceOf(RuntimeException.class);
        }

        String name = "name " + nameKey(typed).substring(0, 8);
        String failed = "WARN Login failed: " + name + " — bad credentials";
        String last = fallback
                ? "INFO Login refused: fallback attempt budget spent for " + name
                : "INFO Login: skipping " + name + ": failed-sign-in limit reached";
        assertThat(logged()).hasSize(attempts).endsWith(last)
                .filteredOn(failed::equals).hasSize(attempts - 1);
        assertThat(String.join("\n", logged()).toLowerCase(Locale.ROOT)).doesNotContain("typed");
    }

    @Test
    @DisplayName("an account reached by what was typed is logged by its id, not by that text")
    void accountLoggedById() {
        when(users.findByEmail("Typed.Secret@Five.example"))
                .thenReturn(Optional.of(account(7L, "reader", OTHER_STORED, true)));

        badCredentials("Typed.Secret@Five.example", WRONG);

        assertThat(logged()).containsExactly("WARN Login failed: user id 7 — bad credentials");
    }

    @Test
    @DisplayName("the stand-in hash is encoded at start-up, and the first unknown name only compares")
    void standInHashAtStartUp() throws NoSuchMethodException {
        dummyEncodes();
        assertThat(AuthenticationService.class.getDeclaredMethod("prepareDummyHash")
                .isAnnotationPresent(PostConstruct.class)).isTrue();

        service.prepareDummyHash();
        verify(encoder).encode(DUMMY_SOURCE);
        badCredentials("ghost", TYPED);

        verify(encoder).matches(TYPED, DUMMY);
        verifyNoMoreInteractions(encoder);
    }

    @Test
    @DisplayName("two sign-ins at once are each compared and each counted")
    void twoAtOnce() throws Exception {
        knownAdmin(STORED, true);
        for (int i = 0; i < 8; i++) {
            signIns.takeForAccount(1L, 10).orElseThrow().settle(true);
        }
        CyclicBarrier bothComparing = new CyclicBarrier(2);
        when(encoder.matches(WRONG, STORED)).thenAnswer(call -> {
            bothComparing.await(10, TimeUnit.SECONDS);
            return false;
        });

        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            CompletableFuture<Void> one = CompletableFuture.runAsync(() -> badCredentials("admin", WRONG), pool);
            CompletableFuture<Void> two = CompletableFuture.runAsync(() -> badCredentials("admin", WRONG), pool);
            CompletableFuture.allOf(one, two).get(20, TimeUnit.SECONDS);
        }

        verify(encoder, times(2)).matches(WRONG, STORED);
        refused("admin", TYPED, false, TooManyAttemptsException.class, LOCKED);
    }
}
