package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.controller.AuthController;
import com.gregochr.goldenhour.controller.GlobalExceptionHandler;
import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.AuthTokens;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.io.UnsupportedEncodingException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * {@code POST /api/auth/login} compared as whole HTTP answers, with the real controller, gate, service,
 * limiter and failure counter: a name with an account and one without are answered alike at every point
 * of the limits, and a blank password is refused before anything is asked.
 */
class SignInAnswersTest {

    private static final String RIGHT = "Right-Pass1!";
    private static final String WRONG = "Wrong-Pass1!";
    private static final String STORED = "stored:" + RIGHT;

    private final AppUserRepository users = mock(AppUserRepository.class);
    private final TokenIssuer tokenIssuer = mock(TokenIssuer.class);
    private final TurnstileService turnstile = mock(TurnstileService.class);
    private final AtomicLong nanos = new AtomicLong();
    private final AuthAttemptLimiter limiter = new AuthAttemptLimiter(nanos::get);
    private final SignInFailureCounter failures =
            new SignInFailureCounter(nanos::get, SignInFailureCounter.MAX_NAMES);
    private final AtomicInteger comparisons = new AtomicInteger();
    private final MockMvc mvc = build();

    /** One HTTP answer, every part of it. */
    private record Answer(int status, Map<String, List<Object>> headers, String body) {
    }

    private static final Map<String, List<Object>> JSON =
            Map.of("Content-Type", List.of("application/json"));
    private static final Answer BAD = new Answer(401, JSON, "{\"error\":\"Invalid username or password\"}");
    private static final Answer TOO_MANY = new Answer(429, JSON,
            "{\"error\":\"Too many attempts. Please wait a few minutes and try again.\"}");

    /** How far through the limit the compared request is. */
    private enum Point { UNDER, AT, OVER }

    private MockMvc build() {
        PasswordEncoder encoder = new PasswordEncoder() {
            @Override
            public String encode(CharSequence raw) {
                return "stored:" + raw;
            }

            @Override
            public boolean matches(CharSequence raw, String stored) {
                comparisons.incrementAndGet();
                return stored.equals("stored:" + raw);
            }
        };
        AuthenticationService service = new AuthenticationService(users, mock(RefreshTokenRepository.class),
                mock(JwtService.class), encoder, limiter, failures, tokenIssuer,
                mock(RefreshFamilyRevoker.class), mock(CredentialChangeWriter.class));
        when(turnstile.isConfigured()).thenReturn(true);
        when(turnstile.verify("good")).thenReturn(true);
        AppUserEntity reader = account(1L, "reader", "reader@example.com");
        AppUserEntity named = account(2L, "both@example.com", "other@example.com");
        AppUserEntity owner = account(3L, "owner", "both@example.com");
        when(users.findByUsername("reader")).thenReturn(Optional.of(reader));
        when(users.findByEmail("reader@example.com")).thenReturn(Optional.of(reader));
        when(users.findActiveByEmailLower("reader@example.com")).thenReturn(List.of(reader));
        when(users.findByUsername("both@example.com")).thenReturn(Optional.of(named));
        when(users.findByEmail("both@example.com")).thenReturn(Optional.of(owner));
        when(tokenIssuer.issue(1L, STORED)).thenReturn(new AuthTokens("access", "refresh",
                Instant.parse("2026-07-16T10:00:00Z"), Instant.parse("2026-08-16T10:00:00Z"), "reader",
                "PRO_USER", false, false, null));
        return MockMvcBuilders.standaloneSetup(new AuthController(service, users,
                mock(RegistrationService.class), turnstile, new TurnstileGate(turnstile, limiter), limiter,
                mock(JwtService.class), mock(PasswordResetService.class)))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
    }

    private static AppUserEntity account(long id, String username, String email) {
        return AppUserEntity.builder().id(id).username(username).email(email).password(STORED)
                .role(UserRole.PRO_USER).enabled(true).build();
    }

    private Answer signIn(String identifier, String password, boolean fallback) {
        String json = "{\"username\":\"" + identifier + "\""
                + (password == null ? "" : ",\"password\":\"" + password + "\"")
                + (fallback ? "" : ",\"turnstileToken\":\"good\"") + "}";
        try {
            MockHttpServletResponse response = mvc.perform(post("/api/auth/login")
                    .contentType(MediaType.APPLICATION_JSON).content(json)).andReturn().getResponse();
            return answer(response);
        } catch (Exception e) {
            throw new AssertionError(e);
        }
    }

    private static Answer answer(MockHttpServletResponse response) throws UnsupportedEncodingException {
        Map<String, List<Object>> headers = new LinkedHashMap<>();
        response.getHeaderNames().forEach(name -> headers.put(name, response.getHeaderValues(name)));
        return new Answer(response.getStatus(), headers, response.getContentAsString());
    }

    static Stream<Arguments> table() {
        List<Arguments> rows = new ArrayList<>();
        Map<String, Integer> names = new LinkedHashMap<>();
        names.put("reader", 1);
        names.put("reader@example.com", 1);
        names.put("  ReaDer@Example.COM  ", 1);
        names.put("Reader", 1);
        names.put("ghost", 1);
        names.put("ghost@example.com", 1);
        names.put("  GhoSt@Example.COM  ", 1);
        names.put("both@example.com", 2);
        names.forEach((name, accounts) -> {
            for (boolean fallback : new boolean[] {false, true}) {
                for (Point point : Point.values()) {
                    rows.add(Arguments.of(name, point, fallback, accounts));
                }
            }
        });
        return rows.stream();
    }

    @ParameterizedTest(name = "{0} {1} fallback={2}")
    @MethodSource("table")
    @DisplayName("every kind of name is answered alike under, at and over each limit")
    void answeredAlike(String identifier, Point point, boolean fallback, int accounts) {
        int limit = fallback ? 5 : 10;
        int earlier = switch (point) {
            case UNDER -> 0;
            case AT -> limit - 1;
            case OVER -> limit;
        };
        for (int i = 0; i < earlier; i++) {
            assertThat(signIn(identifier, WRONG, fallback)).isEqualTo(BAD);
        }
        comparisons.set(0);

        Answer answer = signIn(identifier, WRONG, fallback);

        assertThat(answer).isEqualTo(point == Point.OVER ? TOO_MANY : BAD);
        assertThat(comparisons.get()).isEqualTo(point == Point.OVER ? 0 : accounts);
    }

    @ParameterizedTest
    @ValueSource(strings = {"reader", "ghost"})
    @DisplayName("the fallback's own budget refuses alike when the gate's window has moved on")
    void fallbackBudgetAcrossGateWindows(String name) {
        signIn(name.toUpperCase(Locale.ROOT), WRONG, true);
        nanos.set(Duration.ofMinutes(14).toNanos());
        for (int i = 0; i < 4; i++) {
            assertThat(signIn(name, WRONG, true)).isEqualTo(BAD);
        }
        nanos.set(Duration.ofMinutes(15).toNanos());

        assertThat(signIn(name, WRONG, true)).isEqualTo(BAD);
        assertThat(signIn(name, WRONG, true)).isEqualTo(TOO_MANY);
    }

    @Test
    @DisplayName("one account reached by username and by email has one allowance")
    void oneAllowancePerAccount() {
        for (int i = 0; i < 5; i++) {
            signIn("reader", WRONG, false);
            signIn("reader@example.com", WRONG, false);
        }

        assertThat(signIn("reader", RIGHT, false)).isEqualTo(TOO_MANY);
        assertThat(signIn("reader@example.com", RIGHT, false)).isEqualTo(TOO_MANY);
    }

    @Test
    @DisplayName("a success gives its place back and counts nothing: the tenth failure still locks")
    void successGivesItsPlaceBack() {
        for (int i = 0; i < 9; i++) {
            signIn("reader", WRONG, false);
        }

        assertThat(signIn("reader", RIGHT, false).status()).isEqualTo(200);
        assertThat(signIn("reader", RIGHT, false).status()).isEqualTo(200);
        assertThat(signIn("reader", WRONG, false)).isEqualTo(BAD);
        assertThat(signIn("reader", RIGHT, false)).isEqualTo(TOO_MANY);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", " ", "      "})
    @DisplayName("a missing or blank password is a 400 before anything is asked, counted or compared")
    void blankPassword(String password) {
        for (boolean fallback : new boolean[] {false, true}) {
            for (int i = 0; i < 25; i++) {
                assertThat(signIn("reader", password, fallback))
                        .isEqualTo(new Answer(400, JSON, "{\"error\":\"Password is required\"}"));
            }
        }

        verifyNoInteractions(users, tokenIssuer, turnstile);
        assertThat(comparisons.get()).isZero();
        assertThat(signIn("reader", RIGHT, true).status()).isEqualTo(200);
    }
}
