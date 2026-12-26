package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.exception.InvalidCredentialsException;
import com.gregochr.goldenhour.exception.TooManyAttemptsException;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Sign-ins arriving together are held to the failed-sign-in limit exactly, for an account and a name alike. */
class SignInLimitTogetherTest {

    private static final int AT_ONCE = 40;

    private final AppUserRepository users = mock(AppUserRepository.class);
    private final SignInFailureCounter failures = new SignInFailureCounter();
    private final AtomicInteger comparisons = new AtomicInteger();
    private final AtomicBoolean checkerThrows = new AtomicBoolean();
    private volatile CountDownLatch release = new CountDownLatch(0);

    private final PasswordEncoder encoder = new PasswordEncoder() {
        @Override
        public String encode(CharSequence raw) {
            return "stored:" + raw;
        }

        @Override
        public boolean matches(CharSequence raw, String stored) {
            comparisons.incrementAndGet();
            try {
                assertThat(release.await(30, TimeUnit.SECONDS)).isTrue();
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
            if (checkerThrows.get()) {
                throw new IllegalStateException("checker unavailable");
            }
            return stored.equals("stored:" + raw);
        }
    };

    private final AuthenticationService service = new AuthenticationService(users,
            mock(RefreshTokenRepository.class), mock(JwtService.class), encoder, new AuthAttemptLimiter(),
            failures, mock(TokenIssuer.class), mock(RefreshFamilyRevoker.class),
            mock(CredentialChangeWriter.class));

    private void accountExists() {
        when(users.findByUsername("reader")).thenReturn(Optional.of(AppUserEntity.builder()
                .id(1L).username("reader").password("stored:right").role(UserRole.PRO_USER).enabled(true)
                .build()));
    }

    /**
     * Sends {@code AT_ONCE} wrong sign-ins together. Every admitted one waits inside the comparison until
     * all the others have been refused, so none can have finished when another is admitted.
     */
    private int admittedTogether(String name, int expected) throws Exception {
        comparisons.set(0);
        release = new CountDownLatch(1);
        CountDownLatch refused = new CountDownLatch(AT_ONCE - expected);
        List<Future<?>> results = new ArrayList<>();
        try (ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor()) {
            for (int i = 0; i < AT_ONCE; i++) {
                results.add(pool.submit(() -> {
                    try {
                        service.login(name, "wrong");
                    } catch (TooManyAttemptsException e) {
                        refused.countDown();
                    } catch (InvalidCredentialsException e) {
                        return;
                    }
                }));
            }
            try {
                assertThat(refused.await(10, TimeUnit.SECONDS)).isTrue();
            } finally {
                release.countDown();
            }
            for (Future<?> result : results) {
                result.get(30, TimeUnit.SECONDS);
            }
        }
        return comparisons.get();
    }

    @ParameterizedTest
    @ValueSource(strings = {"reader", "ghost"})
    @DisplayName("of forty at once exactly ten are compared, and the next is refused")
    void exactlyTheLimit(String name) throws Exception {
        accountExists();

        assertThat(admittedTogether(name, 10)).isEqualTo(10);

        assertThatThrownBy(() -> service.login(name, "right")).isExactlyInstanceOf(TooManyAttemptsException.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {"reader", "ghost"})
    @DisplayName("after seven failures, forty at once get the three places left")
    void onlyThePlacesLeft(String name) throws Exception {
        accountExists();
        for (int i = 0; i < 7; i++) {
            assertThatThrownBy(() -> service.login(name, "wrong"))
                    .isExactlyInstanceOf(InvalidCredentialsException.class);
        }

        assertThat(admittedTogether(name, 3)).isEqualTo(3);
    }

    @ParameterizedTest
    @ValueSource(strings = {"reader", "ghost"})
    @DisplayName("a checker that throws counts nothing: all ten places are still there")
    void checkerThrows(String name) throws Exception {
        accountExists();
        checkerThrows.set(true);
        for (int i = 0; i < 25; i++) {
            assertThatThrownBy(() -> service.login(name, "wrong")).isExactlyInstanceOf(IllegalStateException.class);
        }
        checkerThrows.set(false);

        assertThat(admittedTogether(name, 10)).isEqualTo(10);
    }

    @Test
    @DisplayName("a checker that throws on the second account leaves the first's failed comparison counted")
    void checkerThrowsOnTheSecond() {
        AppUserEntity named = AppUserEntity.builder().id(1L).username("a@b.com").password("stored:x")
                .role(UserRole.PRO_USER).enabled(true).build();
        AppUserEntity owner = AppUserEntity.builder().id(7L).username("owner").password("boom")
                .role(UserRole.PRO_USER).enabled(true).build();
        when(users.findByUsername("a@b.com")).thenReturn(Optional.of(named));
        when(users.findByEmail("a@b.com")).thenReturn(Optional.of(owner));
        PasswordEncoder failing = new PasswordEncoder() {
            @Override
            public String encode(CharSequence raw) {
                return "stored:" + raw;
            }

            @Override
            public boolean matches(CharSequence raw, String stored) {
                if (stored.equals("boom")) {
                    throw new IllegalStateException("checker unavailable");
                }
                return false;
            }
        };
        AuthenticationService twoAccounts = new AuthenticationService(users, mock(RefreshTokenRepository.class),
                mock(JwtService.class), failing, new AuthAttemptLimiter(), failures, mock(TokenIssuer.class),
                mock(RefreshFamilyRevoker.class), mock(CredentialChangeWriter.class));

        assertThatThrownBy(() -> twoAccounts.login("a@b.com", "wrong"))
                .isExactlyInstanceOf(IllegalStateException.class);

        assertThat(placesLeft(1L)).isEqualTo(9);
        assertThat(placesLeft(7L)).isEqualTo(10);
    }

    private int placesLeft(long id) {
        List<SignInFailureCounter.Place> taken = new ArrayList<>();
        Optional<SignInFailureCounter.Place> next = failures.takeForAccount(id, 10);
        while (next.isPresent() && taken.size() <= 10) {
            taken.add(next.get());
            next = failures.takeForAccount(id, 10);
        }
        taken.forEach(SignInFailureCounter.Place::handBack);
        return taken.size();
    }
}
