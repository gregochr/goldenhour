package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SeasonEntity;
import com.gregochr.goldenhour.model.PlaceSeason;
import com.gregochr.goldenhour.repository.LocationSeasonRepository;
import com.gregochr.goldenhour.repository.SeasonRepository;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import com.gregochr.goldenhour.entity.LocationSeasonEntity;
import org.assertj.core.groups.Tuple;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.exception.InvalidParkingSpotException;
import com.gregochr.goldenhour.model.AddLocationRequest;
import com.gregochr.goldenhour.model.ParkingSpot;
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
import java.time.ZoneOffset;
import java.time.Instant;
import java.time.Clock;
import java.util.HashMap;
import java.util.Map;
import java.util.stream.Stream;
import java.util.List;
import java.util.Set;

import static com.gregochr.goldenhour.service.LocationRequests.update;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

/**
 * {@link LocationService}'s column-scoped writes, read back from an H2 database. {@code enabled}, the failure
 * columns, the drive-target instant and the drive point are {@code updatable = false}: {@code save} writes none of
 * them, so only a read from the database shows that the scoped update ran.
 */
@DataJpaTest
@Import({LocationService.class, ParkingSpotService.class, NameNamespaceGuard.class, SubRegionMembershipService.class,
        ServedBriefingEpoch.class, PlaceSeasonService.class, SeasonCalendar.class,
        LocationServiceScopedWritePersistenceTest.FixedClock.class})
class LocationServiceScopedWritePersistenceTest {

    private static final LocalDateTime OLD = LocalDateTime.of(2026, 2, 22, 12, 0);

    @TestConfiguration
    static class FixedClock {

        @Bean
        Clock clock() {
            return Clock.fixed(Instant.parse("2026-04-20T12:00:00Z"), ZoneOffset.UTC);
        }
    }

    @Autowired
    private SeasonRepository seasonRepository;

    @Autowired
    private LocationSeasonRepository seasonLinks;

    @Autowired
    private LocationService service;

    @Autowired
    private TestEntityManager entityManager;

    @Autowired
    private ParkingSpotService spots;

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
        return update().drivePoint(name, lat, lon).clearDrive(clear).build();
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

        service.update(id, update().name("Bamburgh Castle").lat(55.61).lon(-1.71).build());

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

        service.update(id, update().solar(Set.of(SolarEventType.SUNSET)).types(Set.of(LocationType.SEASCAPE))
                .tides(Set.of(TideType.HIGH)).mistProne(true).elevation(42).floor(5, 55.59, -1.69)
                .tidePoint(55.61, -1.69).build());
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
        service.update(id, update().mistProne(false).clearFloor(true).clearTide(true).build());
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

    // ---- walk and other parking spots (parking-spots-plan) ----

    private static final ParkingSpot SHORE = new ParkingSpot("Example Farm shore", 55.59, -1.71, "When full", 8);

    private static final ParkingSpot BAY = new ParkingSpot("Example Bay", 55.61, -1.69, null, null);

    private Long plantWithMainSpot() {
        Long id = plant(true, null);
        service.update(id, update().drivePoint("Example car park", 55.58, -1.65).walk(30).build());
        entityManager.flush();
        entityManager.clear();
        clearInvocations(userDriveTimeWriter, regionDriveTimeWriter);
        return id;
    }

    @Test
    @DisplayName("a walk-only change is saved and keeps the drive times")
    void walkOnlyChangeKeepsDriveTimes() {
        Long id = plantWithMainSpot();
        LocalDateTime before = reload(id).getDriveTargetChangedAt();
        entityManager.clear();

        service.update(id, update().walk(45).build());

        LocationEntity stored = reload(id);
        assertThat(stored.getDrivePointWalkMinutes()).isEqualTo(45);
        assertThat(stored.getDrivePointName()).isEqualTo("Example car park");
        assertThat(stored.getDriveTargetChangedAt()).isEqualTo(before);
        verifyNoInteractions(userDriveTimeWriter, regionDriveTimeWriter);
    }

    @Test
    @DisplayName("renaming the drive point keeps the walk; moving it drops the walk unless one is given")
    void renameKeepsWalkMoveClearsIt() {
        Long id = plantWithMainSpot();

        service.update(id, update().drivePoint("Example lay-by", 55.58, -1.65).build());
        assertThat(reload(id).getDrivePointWalkMinutes()).isEqualTo(30);
        entityManager.clear();

        service.update(id, update().drivePoint("Example lay-by", 55.581, -1.65).build());
        assertThat(reload(id).getDrivePointWalkMinutes()).isNull();
        entityManager.clear();

        service.update(id, update().drivePoint("Example lay-by", 55.582, -1.65).walk(12).build());
        assertThat(reload(id).getDrivePointWalkMinutes()).isEqualTo(12);
    }

    @Test
    @DisplayName("clearing the drive point clears the walk and keeps the other spots")
    void clearingDrivePointClearsWalkKeepsSpots() {
        Long id = plantWithMainSpot();
        service.update(id, update().spots(List.of(SHORE)).build());

        service.update(id, update().clearDrive(true).build());

        LocationEntity stored = reload(id);
        assertThat(stored.hasDrivePoint()).isFalse();
        assertThat(stored.getDrivePointWalkMinutes()).isNull();
        assertThat(spots.forLocation(id)).containsExactly(SHORE);
    }

    @Test
    @DisplayName("parking spots: absent leaves them, empty removes them, and a reorder is rewritten in order")
    void spotsAbsentEmptyAndReordered() {
        Long id = plantWithMainSpot();
        service.update(id, update().spots(List.of(SHORE, BAY)).build());
        entityManager.flush();
        entityManager.clear();

        service.update(id, update().mistProne(true).build());
        assertThat(spots.forLocation(id)).containsExactly(SHORE, BAY);

        service.update(id, update().spots(List.of(BAY, SHORE)).build());
        entityManager.flush();
        entityManager.clear();
        assertThat(spots.forLocation(id)).containsExactly(BAY, SHORE);
        assertThat(spots.byLocation()).containsEntry(id, List.of(BAY, SHORE));

        service.update(id, update().spots(List.of()).build());
        entityManager.flush();
        entityManager.clear();
        assertThat(spots.forLocation(id)).isEmpty();
    }

    @Test
    @DisplayName("a swap writes the new main spot and its walk and the old one into the list, and invalidates")
    void swapInvalidatesDriveTimes() {
        Long id = plantWithMainSpot();
        service.update(id, update().spots(List.of(SHORE)).build());
        clearInvocations(userDriveTimeWriter, regionDriveTimeWriter);

        ParkingSpot oldMain = new ParkingSpot("Example car park", 55.58, -1.65, null, 30);
        service.update(id, update().drivePoint(SHORE.name(), SHORE.lat(), SHORE.lon()).walk(SHORE.walkMinutes())
                .spots(List.of(oldMain)).build());

        LocationEntity stored = reload(id);
        assertThat(stored.getDrivePointName()).isEqualTo("Example Farm shore");
        assertThat(stored.getDrivePointWalkMinutes()).isEqualTo(8);
        assertThat(spots.forLocation(id)).containsExactly(oldMain);
        verify(userDriveTimeWriter).clearForLocation(id);
        verify(regionDriveTimeWriter).clearForLocation(id);
    }

    @Test
    @DisplayName("a pin move that strands a stored spot is refused naming it, unless the same save moves the spot")
    void pinMoveAndSpotFixInOneSave() {
        Long id = plantWithMainSpot();
        service.update(id, update().spots(List.of(SHORE)).build());
        entityManager.flush();
        entityManager.clear();

        assertThatThrownBy(() -> service.update(id, update().lat(56.0).lon(-1.7).clearDrive(true).build()))
                .isInstanceOf(InvalidParkingSpotException.class)
                .hasMessageContaining("Example Farm shore").hasMessageContaining("25 km");
        // The service's own transaction would roll the refused edit back; drop it from this test's one.
        entityManager.clear();
        assertThat(entityManager.find(LocationEntity.class, id).getLat()).isEqualTo(55.6);
        entityManager.clear();

        ParkingSpot moved = new ParkingSpot("Example Farm shore", 56.01, -1.7, "When full", 8);
        service.update(id, update().lat(56.0).lon(-1.7).clearDrive(true).spots(List.of(moved)).build());

        assertThat(reload(id).getLat()).isEqualTo(56.0);
        assertThat(spots.forLocation(id)).containsExactly(moved);
    }

    @Test
    @DisplayName("enable, disable, reset and a plain edit write none of the walk or the spots")
    void otherSavePathsWriteNeither() {
        Long id = plantWithMainSpot();
        service.update(id, update().spots(List.of(SHORE)).build());
        entityManager.flush();
        entityManager.clear();

        LocationEntity managed = entityManager.find(LocationEntity.class, id);
        managed.setDrivePointWalkMinutes(99);
        service.setEnabled(id, false);
        service.setEnabled(id, true);
        service.resetFailures("Bamburgh");
        service.update(id, update().name("Bamburgh Castle").mistProne(true).build());

        assertThat(reload(id).getDrivePointWalkMinutes()).isEqualTo(30);
        assertThat(spots.forLocation(id)).containsExactly(SHORE);
    }

    @Test
    @DisplayName("add() stores the walk and the spots in order")
    void addStoresWalkAndSpots() {
        LocationEntity saved = service.add(LocationRequests.add("Example Head", 55.49, -1.59)
                .region(region.getId()).drivePoint("Example car park", 55.48, -1.59).walk(20)
                .spots(List.of(
                        new ParkingSpot("Example Farm shore", 55.47, -1.59, " ", 8),
                        new ParkingSpot(" Example Bay ", 55.46, -1.59, " Summer ", null)))
                .build());

        assertThat(reload(saved.getId()).getDrivePointWalkMinutes()).isEqualTo(20);
        assertThat(spots.forLocation(saved.getId())).containsExactly(
                new ParkingSpot("Example Farm shore", 55.47, -1.59, null, 8),
                new ParkingSpot("Example Bay", 55.46, -1.59, "Summer", null));
    }

    @Test
    @DisplayName("known for and seasons are written on add and update, kept when absent and cleared when blank")
    void knownForAndSeasonsAreWrittenKeptAndCleared() {
        seasonRepository.save(SeasonEntity.builder().code("example-bloom")
                .label("Example Bloom").icon("flower").startDay("04-01").endDay("05-01").build());
        Long id = plant(true, null);

        service.update(id, update().knownFor("  An old wreck on the sand  ")
                .seasons(List.of(new PlaceSeason("example-bloom", " Above Example Farm "))).build());
        entityManager.clear();

        assertThat(reload(id).getKnownFor()).isEqualTo("An old wreck on the sand");
        assertThat(seasonLinks.findByLocation(id)).singleElement()
                .satisfies(link -> assertThat(link.getNote()).isEqualTo("Above Example Farm"));

        service.update(id, update().name("Example Renamed").build());
        entityManager.clear();

        assertThat(reload(id).getKnownFor()).isEqualTo("An old wreck on the sand");
        assertThat(seasonLinks.findByLocation(id)).hasSize(1);

        service.update(id, update().knownFor("").seasons(List.of()).build());
        entityManager.clear();

        assertThat(reload(id).getKnownFor()).isNull();
        assertThat(seasonLinks.findByLocation(id)).isEmpty();
    }

    @Test
    @DisplayName("an unknown season code refuses the add by name and saves no location")
    void unknownSeasonOnAddSavesNothing() {
        AddLocationRequest request = addWith("Example Moor", null, List.of(new PlaceSeason("example-snow", null)));

        assertThatThrownBy(() -> service.add(request))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Unknown season 'example-snow'");
        assertThat(entityManager.getEntityManager()
                .createQuery("select count(l) from LocationEntity l", Long.class).getSingleResult()).isZero();
    }

    @Test
    @DisplayName("a new location keeps its seasons and trimmed known for; 201 characters is refused")
    void addWritesSeasonsAndKnownFor() {
        seasonRepository.save(SeasonEntity.builder().code("example-bloom").label("Example Bloom").icon("flower")
                .startDay("04-01").endDay("05-01").build());

        Long id = service.add(addWith("Example Moor", " An old wreck ",
                List.of(new PlaceSeason("example-bloom", null)))).getId();
        entityManager.flush();
        entityManager.clear();

        assertThat(reload(id).getKnownFor()).isEqualTo("An old wreck");
        assertThat(seasonLinks.findByLocation(id)).hasSize(1);
        assertThatThrownBy(() -> service.add(addWith("Example Farm", "x".repeat(201), null)))
                .hasMessage("'Known for' must be at most 200 characters");
        assertThatThrownBy(() -> service.update(id, update().knownFor("x".repeat(201)).build()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private AddLocationRequest addWith(String name, String knownFor, List<PlaceSeason> seasons) {
        return LocationRequests.add(name, 55.0, -1.5).region(region.getId()).seasons(seasons).knownFor(knownFor)
                .build();
    }

    private static final String NOTE = "Above Example Farm";

    static Stream<Arguments> seasonChanges() {
        PlaceSeason a = new PlaceSeason("example-a", NOTE);
        PlaceSeason b = new PlaceSeason("example-b", null);
        PlaceSeason c = new PlaceSeason("example-c", "By the gate");
        PlaceSeason changed = new PlaceSeason("example-a", "Below Example Farm");
        PlaceSeason bare = new PlaceSeason("example-a", null);
        return Stream.of(
                Arguments.of("one kept, one added", List.of(a), List.of(a, b)),
                Arguments.of("one kept with a changed note, one added", List.of(a), List.of(changed, b)),
                Arguments.of("a note changed alone", List.of(a, b), List.of(changed, b)),
                Arguments.of("a note cleared", List.of(a), List.of(bare)),
                Arguments.of("one of two removed", List.of(a, c), List.of(a)),
                Arguments.of("one swapped for another", List.of(a, b), List.of(a, c)),
                Arguments.of("reorder only", List.of(a, c), List.of(c, a)),
                Arguments.of("all removed", List.of(a, c), List.of()));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("seasonChanges")
    @DisplayName("update() leaves exactly the seasons and notes it was given")
    void updateLeavesExactlyTheSeasonsGiven(String name, List<PlaceSeason> before, List<PlaceSeason> after) {
        Map<String, Long> ids = new HashMap<>();
        for (String code : List.of("example-a", "example-b", "example-c")) {
            ids.put(code, seasonRepository.save(SeasonEntity.builder().code(code).label(code).icon("flower")
                    .startDay("04-01").endDay("05-01").build()).getId());
        }
        Long id = plant(true, null);
        service.update(id, update().seasons(before).build());
        entityManager.flush();
        entityManager.clear();

        service.update(id, update().seasons(after).build());
        entityManager.flush();
        entityManager.clear();

        Tuple[] expected = after.stream().map(s -> tuple(ids.get(s.code()), s.note())).toArray(Tuple[]::new);
        assertThat(seasonLinks.findByLocation(id))
                .extracting(link -> link.getId().getSeasonId(), LocationSeasonEntity::getNote)
                .containsExactlyInAnyOrder(expected);
    }
}
