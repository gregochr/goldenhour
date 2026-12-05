package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.SubRegionProperties;
import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.AreaEntity;
import com.gregochr.goldenhour.entity.AreaKind;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.exception.SubRegionsLockedException;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.AppUserSubRegionRepository;
import com.gregochr.goldenhour.repository.AreaRepository;
import com.gregochr.goldenhour.repository.LocationSubRegionRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * The branches of {@link UserSubRegionService#replacePicks} the other tests do not pin: the order of the
 * repository calls that decide a change, the lost-race answer when no stamp exists, and the first-choice and
 * grace writes.
 */
@ExtendWith(MockitoExtension.class)
class UserSubRegionServiceStepsTest {

    private static final Long USER_ID = 5L;
    private static final Long BERWICK = 10L;
    private static final Long BAMBURGH = 11L;
    private static final Instant NOW = Instant.parse("2026-12-10T12:00:00Z");
    private static final LocalDateTime NOW_LOCAL = LocalDateTime.of(2026, 12, 10, 12, 0);

    @Mock
    private AppUserRepository userRepository;
    @Mock
    private AppUserSubRegionRepository pickRepository;
    @Mock
    private AreaRepository areaRepository;
    @Mock
    private LocationSubRegionRepository membership;
    @Mock
    private SubRegionPolicyService policy;

    private UserSubRegionService service;

    @BeforeEach
    void setUp() {
        service = new UserSubRegionService(userRepository, pickRepository, areaRepository, membership, policy,
                new SubRegionProperties(), Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private static AppUserEntity lite(LocalDate graceUntil, LocalDateTime changedAt) {
        return AppUserEntity.builder().id(USER_ID).username("anna").role(UserRole.LITE_USER).enabled(true)
                .subRegionsGraceUntil(graceUntil).subRegionsChangedAt(changedAt).build();
    }

    private static AreaEntity subRegion(Long id) {
        AreaEntity area = new AreaEntity();
        area.setId(id);
        area.setName("Sub-region " + id);
        area.setKind(AreaKind.SUB_REGION);
        return area;
    }

    private void stubReplace(AppUserEntity user, List<Long> current, Long desired) {
        when(userRepository.findIdByUsername("anna")).thenReturn(Optional.of(USER_ID));
        when(userRepository.findByIdForUpdate(USER_ID)).thenReturn(Optional.of(user));
        when(policy.getLiteLimit()).thenReturn(3);
        when(areaRepository.findAllById(Set.of(desired))).thenReturn(List.of(subRegion(desired)));
        when(pickRepository.findAreaIdsByUserId(USER_ID)).thenReturn(current);
    }

    @Test
    @DisplayName("a lost race with no stamp anywhere answers the lock length from today (10 Dec + 30 = 9 Jan)")
    void lostRace_withNoFreshStamp_answersTodayPlusLockDays() {
        stubReplace(lite(null, null), List.of(BERWICK), BAMBURGH);
        when(userRepository.stampSubRegionsChangedIfUnlocked(USER_ID, NOW_LOCAL, LocalDateTime.of(2026, 11, 11, 0, 0)))
                .thenReturn(0);
        when(userRepository.findById(USER_ID)).thenReturn(Optional.of(lite(null, null)));

        assertThatThrownBy(() -> service.replacePicks("anna", List.of(BAMBURGH)))
                .isInstanceOfSatisfying(SubRegionsLockedException.class,
                        e -> assertThat(e.getNextChangeOn()).isEqualTo(LocalDate.of(2027, 1, 9)));

        verify(userRepository).findIdByUsername("anna");
        verify(userRepository).findByIdForUpdate(USER_ID);
        verify(userRepository).stampSubRegionsChangedIfUnlocked(USER_ID, NOW_LOCAL,
                LocalDateTime.of(2026, 11, 11, 0, 0));
        verify(userRepository).findById(USER_ID);
        verifyNoMoreInteractions(userRepository);
        verify(pickRepository).findAreaIdsByUserId(USER_ID);
        verifyNoMoreInteractions(pickRepository);
    }

    @Test
    @DisplayName("a first choice starts grace for today + 6 days, stamps, then inserts, in that order")
    void firstChoice_startsGraceStampsThenWrites() {
        stubReplace(lite(null, null), List.of(), BAMBURGH);
        when(userRepository.findById(USER_ID)).thenReturn(Optional.of(lite(LocalDate.of(2026, 12, 16), NOW_LOCAL)));

        service.replacePicks("anna", List.of(BAMBURGH));

        InOrder order = inOrder(userRepository, pickRepository);
        order.verify(userRepository).findByIdForUpdate(USER_ID);
        order.verify(pickRepository).findAreaIdsByUserId(USER_ID);
        order.verify(userRepository).startSubRegionGraceIfUnset(USER_ID, LocalDate.of(2026, 12, 16));
        order.verify(userRepository).stampSubRegionsChanged(USER_ID, NOW_LOCAL);
        order.verify(pickRepository).insertPick(USER_ID, BAMBURGH, NOW_LOCAL);
        verify(userRepository).findIdByUsername("anna");
        verify(userRepository).findById(USER_ID);
        verifyNoMoreInteractions(userRepository);
        verify(pickRepository, times(2)).findAreaIdsByUserId(USER_ID);
        verifyNoMoreInteractions(pickRepository);
    }

    @Test
    @DisplayName("on the last grace day a swap stamps without the conditional update and deletes then inserts")
    void lastGraceDay_swapStampsUnconditionally() {
        stubReplace(lite(LocalDate.of(2026, 12, 10), null), List.of(BERWICK), BAMBURGH);
        when(userRepository.findById(USER_ID)).thenReturn(Optional.of(lite(LocalDate.of(2026, 12, 10), NOW_LOCAL)));

        service.replacePicks("anna", List.of(BAMBURGH));

        InOrder order = inOrder(userRepository, pickRepository);
        order.verify(userRepository).stampSubRegionsChanged(USER_ID, NOW_LOCAL);
        order.verify(pickRepository).deletePicks(USER_ID, Set.of(BERWICK));
        order.verify(pickRepository).insertPick(USER_ID, BAMBURGH, NOW_LOCAL);
        verify(userRepository).findIdByUsername("anna");
        verify(userRepository).findByIdForUpdate(USER_ID);
        verify(userRepository).findById(USER_ID);
        verifyNoMoreInteractions(userRepository);
        verify(pickRepository, times(2)).findAreaIdsByUserId(USER_ID);
        verifyNoMoreInteractions(pickRepository);
    }

    @Test
    @DisplayName("a Pro reader is refused after the row lock and before any pick is read")
    void proReader_refusedAfterTheLock() {
        AppUserEntity pro = AppUserEntity.builder().id(USER_ID).username("anna").role(UserRole.PRO_USER)
                .enabled(true).build();
        when(userRepository.findIdByUsername("anna")).thenReturn(Optional.of(USER_ID));
        when(userRepository.findByIdForUpdate(USER_ID)).thenReturn(Optional.of(pro));

        assertThatThrownBy(() -> service.replacePicks("anna", List.of(BAMBURGH)))
                .isInstanceOf(org.springframework.security.access.AccessDeniedException.class)
                .hasMessage("Only a Lite account picks sub-regions");

        verifyNoMoreInteractions(pickRepository);
    }
}
