package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.PostcodesIoClient;
import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.InterestsRequest;
import com.gregochr.goldenhour.model.SaveHomeRequest;
import com.gregochr.goldenhour.model.UserSettingsResponse;
import com.gregochr.goldenhour.repository.AppUserRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The reader's interests end to end through the real {@link UserSettingsService} and repository on H2
 * (night-nav plan Contract 3): the defaults, the write, the dismissal, the writes that must not set
 * "asked", and that a whole-entity {@code save()} can write none of the three columns.
 *
 * <p>Each service call commits on its own (no test transaction), as in production.
 */
@DataJpaTest
@Import({UserSettingsService.class, UserDriveTimeWriter.class, InterestsRoundTripTest.FixedClock.class})
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class InterestsRoundTripTest {

    private static final Instant NOW = Instant.parse("2031-10-17T10:15:30Z");
    private static final String USERNAME = "interests";

    /** The one clock every service in this context reads. */
    @TestConfiguration
    static class FixedClock {
        @Bean
        Clock clock() {
            return Clock.fixed(NOW, ZoneOffset.UTC);
        }
    }

    @MockitoBean
    private DriveDurationService driveDurationService;

    @MockitoBean
    private PostcodesIoClient postcodesIoClient;

    @Autowired
    private UserSettingsService settingsService;

    @Autowired
    private AppUserRepository userRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private final Authentication auth = new TestingAuthenticationToken(USERNAME, "n/a");

    @BeforeEach
    void persistReader() {
        userRepository.save(AppUserEntity.builder()
                .username(USERNAME)
                .password("{bcrypt}hash")
                .role(UserRole.LITE_USER)
                .enabled(true)
                .createdAt(LocalDateTime.of(2026, 1, 1, 12, 0))
                .email("interests@example.com")
                .build());
    }

    @AfterEach
    void deleteCommittedRows() {
        jdbcTemplate.update("DELETE FROM user_drive_time");
        jdbcTemplate.update("DELETE FROM app_user");
    }

    private AppUserEntity row() {
        return userRepository.findByUsername(USERNAME).orElseThrow();
    }

    @Test
    @DisplayName("a new account reads night sky events on, dark sky nights off, not asked")
    void defaults() {
        UserSettingsResponse response = settingsService.getSettings(auth);

        assertThat(response.nightSkyEvents()).isTrue();
        assertThat(response.darkSkyNights()).isFalse();
        assertThat(response.interestsAsked()).isFalse();
    }

    @Test
    @DisplayName("saving stores both values, sets asked, and the write's own response already says so")
    void saveStoresBothAndSetsAsked() {
        UserSettingsResponse saved = settingsService.saveInterests(auth, new InterestsRequest(false, true));

        assertThat(saved.nightSkyEvents()).isFalse();
        assertThat(saved.darkSkyNights()).isTrue();
        assertThat(saved.interestsAsked()).isTrue();
        assertThat(row().isNightSkyEvents()).isFalse();
        assertThat(row().isDarkSkyNights()).isTrue();
        assertThat(row().getInterestsAskedAt()).isEqualTo(NOW);
    }

    @Test
    @DisplayName("dismissing sets asked and changes neither interest, from the defaults or from a choice")
    void dismissChangesNeitherInterest() {
        UserSettingsResponse fromDefaults = settingsService.markInterestsDismissed(auth);
        assertThat(fromDefaults.nightSkyEvents()).isTrue();
        assertThat(fromDefaults.darkSkyNights()).isFalse();
        assertThat(fromDefaults.interestsAsked()).isTrue();
        assertThat(row().getInterestsAskedAt()).isEqualTo(NOW);

        settingsService.saveInterests(auth, new InterestsRequest(false, true));
        UserSettingsResponse fromChoice = settingsService.markInterestsDismissed(auth);
        assertThat(fromChoice.nightSkyEvents()).isFalse();
        assertThat(fromChoice.darkSkyNights()).isTrue();
    }

    @Test
    @DisplayName("saving a home and dismissing the postcode prompt leave the interests question unasked")
    void homeAndPostcodeDismissalLeaveAskedFalse() {
        assertThat(settingsService.saveHome(auth,
                new SaveHomeRequest("DH1 3LE", 54.7761, -1.5733, null)).interestsAsked()).isFalse();
        assertThat(settingsService.markPostcodePromptDismissed(auth).interestsAsked()).isFalse();
        assertThat(row().getInterestsAskedAt()).isNull();
    }

    @Test
    @DisplayName("a whole-entity save writes none of the three columns")
    void entitySaveCannotWriteThem() {
        AppUserEntity stale = row();
        stale.setNightSkyEvents(false);
        stale.setDarkSkyNights(true);
        stale.setInterestsAskedAt(NOW);
        userRepository.save(stale);

        assertThat(row().isNightSkyEvents()).isTrue();
        assertThat(row().isDarkSkyNights()).isFalse();
        assertThat(row().getInterestsAskedAt()).isNull();
    }
}
