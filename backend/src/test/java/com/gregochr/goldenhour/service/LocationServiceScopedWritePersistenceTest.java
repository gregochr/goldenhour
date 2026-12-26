package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.AddLocationRequest;
import com.gregochr.goldenhour.model.UpdateLocationRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.time.LocalDateTime;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

/**
 * {@link LocationService}'s column-scoped writes, read back from an H2 database. {@code enabled}, the failure
 * columns, the drive-target instant and the drive point are {@code updatable = false}: {@code save} writes none of
 * them, so only a read from the database shows that the scoped update ran.
 */
@DataJpaTest
@Import({LocationService.class, NameNamespaceGuard.class, SubRegionMembershipService.class,
        ServedBriefingEpoch.class})
class LocationServiceScopedWritePersistenceTest {

    private static final LocalDateTime OLD = LocalDateTime.of(2026, 2, 22, 12, 0);

    @Autowired
    private LocationService service;

    @Autowired
    private TestEntityManager entityManager;

    @MockitoBean
    private TideService tideService;

    @MockitoBean
    private LocationEnrichmentService enrichment;

    @MockitoBean
    private UserDriveTimeWriter userDriveTimeWriter;

    @MockitoBean
    private RegionDriveTimeWriter regionDriveTimeWriter;

    private RegionEntity region;

    @BeforeEach
    void plantRegion() {
        region = entityManager.persistAndFlush(RegionEntity.builder().name("Northumberland").createdAt(OLD).build());
    }

    private Long plant(boolean enabled, String disabledReason) {
        LocationEntity entity = LocationEntity.builder().name("Bamburgh").lat(55.6).lon(-1.7).region(region)
                .enabled(enabled).createdAt(OLD).driveTargetChangedAt(OLD).consecutiveFailures(3)
                .lastFailureAt(OLD).disabledReason(disabledReason).build();
        Long id = entityManager.persistAndFlush(entity).getId();
        entityManager.clear();
        return id;
    }

    private LocationEntity reload(Long id) {
        entityManager.flush();
        entityManager.clear();
        return entityManager.find(LocationEntity.class, id);
    }

    private static UpdateLocationRequest drivePoint(String name, Double lat, Double lon, Boolean clear) {
        return new UpdateLocationRequest(null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, name, lat, lon, clear);
    }

    @Test
    @DisplayName("setEnabled(false) writes enabled and leaves the failure columns and drive target alone")
    void disableWritesEnabledOnly() {
        Long id = plant(true, null);

        service.setEnabled(id, false);

        LocationEntity stored = reload(id);
        assertThat(stored.isEnabled()).isFalse();
        assertThat(stored.getConsecutiveFailures()).isEqualTo(3);
        assertThat(stored.getLastFailureAt()).isEqualTo(OLD);
        assertThat(stored.getDriveTargetChangedAt()).isEqualTo(OLD);
    }

    @Test
    @DisplayName("setEnabled(true) writes enabled, clears the failure columns and stamps the drive target")
    void reEnableWritesEnabledFailuresAndDriveTarget() {
        Long id = plant(false, "auto");

        LocationEntity returned = service.setEnabled(id, true);

        LocationEntity stored = reload(id);
        assertThat(stored.isEnabled()).isTrue();
        assertThat(stored.getConsecutiveFailures()).isZero();
        assertThat(stored.getLastFailureAt()).isNull();
        assertThat(stored.getDisabledReason()).isNull();
        assertThat(stored.getDriveTargetChangedAt()).isAfter(OLD)
                .isCloseTo(returned.getDriveTargetChangedAt(), org.assertj.core.api.Assertions.within(1,
                        java.time.temporal.ChronoUnit.MILLIS));
    }

    @Test
    @DisplayName("setEnabled(true) of an enabled location clears the failures without stamping the drive target")
    void enableAlreadyOnKeepsDriveTarget() {
        Long id = plant(true, null);

        service.setEnabled(id, true);

        LocationEntity stored = reload(id);
        assertThat(stored.getConsecutiveFailures()).isZero();
        assertThat(stored.getDriveTargetChangedAt()).isEqualTo(OLD);
    }

    @Test
    @DisplayName("resetFailures() of an auto-disabled location writes enabled, the failure columns and drive target")
    void resetFailuresReEnables() {
        Long id = plant(false, "auto");

        service.resetFailures("Bamburgh");

        LocationEntity stored = reload(id);
        assertThat(stored.isEnabled()).isTrue();
        assertThat(stored.getConsecutiveFailures()).isZero();
        assertThat(stored.getLastFailureAt()).isNull();
        assertThat(stored.getDisabledReason()).isNull();
        assertThat(stored.getDriveTargetChangedAt()).isAfter(OLD);
    }

    @Test
    @DisplayName("resetFailures() of a location an admin switched off clears failures and leaves it off")
    void resetFailuresLeavesAdminDisabledOff() {
        Long id = plant(false, null);

        service.resetFailures("Bamburgh");

        LocationEntity stored = reload(id);
        assertThat(stored.isEnabled()).isFalse();
        assertThat(stored.getConsecutiveFailures()).isZero();
        assertThat(stored.getLastFailureAt()).isNull();
        assertThat(stored.getDriveTargetChangedAt()).isEqualTo(OLD);
    }

    @Test
    @DisplayName("update() writes a drive point, stamps the drive target and clears the location's drive times")
    void updateSetsDrivePoint() {
        Long id = plant(true, null);

        service.update(id, drivePoint(" Seahouses ", 55.58, -1.65, null));

        LocationEntity stored = reload(id);
        assertThat(stored.getDrivePointName()).isEqualTo("Seahouses");
        assertThat(stored.getDrivePointLat()).isEqualTo(55.58);
        assertThat(stored.getDrivePointLon()).isEqualTo(-1.65);
        assertThat(stored.getDriveTargetChangedAt()).isAfter(OLD);
        verify(userDriveTimeWriter).clearForLocation(id);
        verify(regionDriveTimeWriter).clearForLocation(id);
    }

    @Test
    @DisplayName("update() with clearDrivePoint nulls the three drive-point columns")
    void updateClearsDrivePoint() {
        Long id = plant(true, null);
        service.update(id, drivePoint("Seahouses", 55.58, -1.65, null));
        entityManager.flush();
        entityManager.clear();

        service.update(id, drivePoint(null, null, null, true));

        LocationEntity stored = reload(id);
        assertThat(stored.getDrivePointName()).isNull();
        assertThat(stored.getDrivePointLat()).isNull();
        assertThat(stored.getDrivePointLon()).isNull();
    }

    @Test
    @DisplayName("update() moving the pin stamps the drive target and leaves enabled, failures and region flag")
    void updateMoveLeavesGuardedColumns() {
        Long id = plant(false, "auto");
        LocationEntity managed = entityManager.find(LocationEntity.class, id);
        managed.setEnabled(true);
        managed.setConsecutiveFailures(0);
        managed.setDisabledReason(null);
        managed.setLastFailureAt(null);
        managed.getRegion().setEnabled(false);

        service.update(id, new UpdateLocationRequest("Bamburgh Castle", 55.61, -1.71, null, null, null, null));

        LocationEntity stored = reload(id);
        assertThat(stored.getName()).isEqualTo("Bamburgh Castle");
        assertThat(stored.getLat()).isEqualTo(55.61);
        assertThat(stored.isEnabled()).isFalse();
        assertThat(stored.getConsecutiveFailures()).isEqualTo(3);
        assertThat(stored.getLastFailureAt()).isEqualTo(OLD);
        assertThat(stored.getDisabledReason()).isEqualTo("auto");
        assertThat(entityManager.find(RegionEntity.class, region.getId()).isEnabled()).isTrue();
        assertThat(stored.getDriveTargetChangedAt()).isAfter(OLD);
        verify(userDriveTimeWriter).clearForLocation(id);
    }

    @Test
    @DisplayName("update() persists and clears the heights and tide point, and the types and region")
    void updateStoresAndClearsFields() {
        Long id = plant(true, null);

        service.update(id, new UpdateLocationRequest(null, null, null, Set.of(SolarEventType.SUNSET),
                Set.of(LocationType.SEASCAPE), Set.of(TideType.HIGH), null, true, null, 42, 5, 55.59, -1.69, null,
                55.61, -1.69, null));
        LocationEntity set = reload(id);
        assertThat(set.getSolarEventType()).containsExactly(SolarEventType.SUNSET);
        assertThat(set.getLocationType()).containsExactly(LocationType.SEASCAPE);
        assertThat(set.getTideType()).containsExactly(TideType.HIGH);
        assertThat(set.isMistProne()).isTrue();
        assertThat(set.getElevationMetres()).isEqualTo(42);
        assertThat(set.getValleyFloorMetres()).isEqualTo(5);
        assertThat(set.getValleyFloorLat()).isEqualTo(55.59);
        assertThat(set.getValleyFloorLng()).isEqualTo(-1.69);
        assertThat(set.getTideLat()).isEqualTo(55.61);
        assertThat(set.getTideLng()).isEqualTo(-1.69);
        entityManager.clear();
        service.update(id, new UpdateLocationRequest(null, null, null, null, null, null, null, false, null, null,
                null, null, null, true, null, null, true));
        LocationEntity cleared = reload(id);
        assertThat(cleared.getValleyFloorMetres()).isNull();
        assertThat(cleared.getValleyFloorLat()).isNull();
        assertThat(cleared.getValleyFloorLng()).isNull();
        assertThat(cleared.getTideLat()).isNull();
        assertThat(cleared.getTideLng()).isNull();
        assertThat(cleared.isMistProne()).isFalse();
        assertThat(cleared.getElevationMetres()).isEqualTo(42);
    }

    @Test
    @DisplayName("add() stores every field of the request, switched on, with the drive target at creation")
    void addStoresEveryField() {
        LocationEntity saved = service.add(new AddLocationRequest("Dunstanburgh", 55.49, -1.59,
                Set.of(SolarEventType.SUNRISE), Set.of(LocationType.SEASCAPE), Set.of(TideType.LOW), region.getId(),
                4, 20.5, 12, 55.5, -1.6, true, false, true, null, "Craster", 55.47, -1.59));

        LocationEntity stored = reload(saved.getId());
        assertThat(stored.getName()).isEqualTo("Dunstanburgh");
        assertThat(stored.getRegion().getId()).isEqualTo(region.getId());
        assertThat(stored.getSolarEventType()).containsExactly(SolarEventType.SUNRISE);
        assertThat(stored.getLocationType()).containsExactly(LocationType.SEASCAPE);
        assertThat(stored.getTideType()).containsExactly(TideType.LOW);
        assertThat(stored.getBortleClass()).isEqualTo(4);
        assertThat(stored.getSkyBrightnessSqm()).isEqualTo(20.5);
        assertThat(stored.getElevationMetres()).isEqualTo(12);
        assertThat(stored.getGridLat()).isEqualTo(55.5);
        assertThat(stored.getGridLng()).isEqualTo(-1.6);
        assertThat(stored.isOverlooksWater()).isTrue();
        assertThat(stored.isCoastalTidal()).isFalse();
        assertThat(stored.isMistProne()).isTrue();
        assertThat(stored.isEnabled()).isTrue();
        assertThat(stored.getDrivePointName()).isEqualTo("Craster");
        assertThat(stored.getDrivePointLat()).isEqualTo(55.47);
        assertThat(stored.getDrivePointLon()).isEqualTo(-1.59);
        assertThat(stored.getDriveTargetChangedAt()).isEqualTo(stored.getCreatedAt());
        verifyNoInteractions(userDriveTimeWriter, regionDriveTimeWriter);
    }
}
