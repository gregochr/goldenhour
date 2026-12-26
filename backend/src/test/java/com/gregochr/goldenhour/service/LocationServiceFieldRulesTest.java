package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.exception.RegionStateConflictException;
import com.gregochr.goldenhour.model.AddLocationRequest;
import com.gregochr.goldenhour.model.UpdateLocationRequest;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.util.GeoUtils;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.HashSet;
import java.util.List;
import java.util.NoSuchElementException;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * The checks and field rules of {@link LocationService}: every edge value, which refusal wins when two would apply,
 * each exception's exact type and message, and the order of the calls around the save.
 */
@ExtendWith(MockitoExtension.class)
class LocationServiceFieldRulesTest {

    private static final String LAT = "Latitude must be between -90 and 90";
    private static final String LON = "Longitude must be between -180 and 180";
    private static final String SKY = "Sky brightness must be a number";
    private static final double PIN_LAT = 55.0;
    private static final double PIN_LON = -1.5;

    @Mock
    private LocationRepository locationRepository;
    @Mock
    private RegionRepository regionRepository;
    @Mock
    private TideService tideService;
    @Mock
    private LocationEnrichmentService enrichment;
    @Mock
    private NameNamespaceGuard nameGuard;
    @Mock
    private SubRegionMembershipService membership;
    @Mock
    private UserDriveTimeWriter userDriveTimes;
    @Mock
    private RegionDriveTimeWriter regionDriveTimes;

    private final ServedBriefingEpoch epoch = new ServedBriefingEpoch();
    private LocationService service;

    @BeforeEach
    void setUp() {
        service = new LocationService(locationRepository, regionRepository, tideService, enrichment, nameGuard,
                membership, epoch, userDriveTimes, regionDriveTimes);
    }

    private static AddLocationRequest add(String name, double lat, double lon, Double gridLat, Double gridLng,
            Double sky) {
        return new AddLocationRequest(name, lat, lon, null, null, null, null, null, sky, null, gridLat, gridLng,
                null, null);
    }

    private static Stream<Arguments> badNewLocations() {
        double nan = Double.NaN;
        double inf = Double.POSITIVE_INFINITY;
        String blank = "Location name must not be blank";
        return Stream.of(
                Arguments.of(add(null, 99, 999, 99.0, 999.0, nan), blank),
                Arguments.of(add("", 99, 999, null, null, null), blank),
                Arguments.of(add("  \t", 99, 999, null, null, null), blank),
                Arguments.of(add("A", nan, 999, null, null, null), LAT),
                Arguments.of(add("A", inf, 0, null, null, null), LAT),
                Arguments.of(add("A", -inf, 0, null, null, null), LAT),
                Arguments.of(add("A", 90.0001, 999, 99.0, null, null), LAT),
                Arguments.of(add("A", -90.0001, 0, null, null, null), LAT),
                Arguments.of(add("A", 0, nan, 99.0, null, null), LON),
                Arguments.of(add("A", 0, inf, null, null, null), LON),
                Arguments.of(add("A", 0, -inf, null, null, null), LON),
                Arguments.of(add("A", 0, 180.0001, null, null, null), LON),
                Arguments.of(add("A", 0, -180.0001, null, null, null), LON),
                Arguments.of(add("A", 0, 0, 90.0001, 999.0, nan), LAT),
                Arguments.of(add("A", 0, 0, -90.0001, null, null), LAT),
                Arguments.of(add("A", 0, 0, nan, null, null), LAT),
                Arguments.of(add("A", 0, 0, inf, null, null), LAT),
                Arguments.of(add("A", 0, 0, null, 180.0001, nan), LON),
                Arguments.of(add("A", 0, 0, null, -180.0001, null), LON),
                Arguments.of(add("A", 0, 0, null, nan, null), LON),
                Arguments.of(add("A", 0, 0, null, -inf, null), LON),
                Arguments.of(add("A", 0, 0, null, null, nan), SKY),
                Arguments.of(add("A", 0, 0, null, null, inf), SKY),
                Arguments.of(add("A", 0, 0, null, null, -inf), SKY));
    }

    @ParameterizedTest
    @MethodSource("badNewLocations")
    @DisplayName("add() refuses bad numbers, first failure first, before any repository call")
    void addRefusesBadFields(AddLocationRequest request, String message) {
        assertThatThrownBy(() -> service.add(request))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);

        verifyNoInteractions(locationRepository, regionRepository, nameGuard, membership, tideService);
        assertThat(epoch.current()).isZero();
    }

    private static Stream<Arguments> edgeNewLocations() {
        return Stream.of(
                Arguments.of(add("A", 90, 180, 90.0, 180.0, 0.0)),
                Arguments.of(add("A", -90, -180, -90.0, -180.0, -1.0)),
                Arguments.of(add("A", 0, 0, 0.0, 0.0, null)));
    }

    @ParameterizedTest
    @MethodSource("edgeNewLocations")
    @DisplayName("add() accepts the limits, zero and absent optionals")
    void addAcceptsLimits(AddLocationRequest request) {
        when(locationRepository.existsByName("A")).thenReturn(false);
        when(locationRepository.save(argThat((LocationEntity l) -> l != null && "A".equals(l.getName()))))
                .thenAnswer(inv -> inv.getArgument(0));

        LocationEntity saved = service.add(request);

        assertThat(saved.getLat()).isEqualTo(request.lat());
        assertThat(saved.getGridLat()).isEqualTo(request.gridLat());
        assertThat(saved.getGridLng()).isEqualTo(request.gridLng());
        assertThat(saved.getSkyBrightnessSqm()).isEqualTo(request.skyBrightnessSqm());
    }

    @Test
    @DisplayName("add() checks the name with the raw text, then asks the guard with the trimmed one")
    void addNameChecksOrder() {
        when(locationRepository.existsByName(" A ")).thenReturn(false);
        when(nameGuard.locationNameClash("A", null)).thenReturn(Optional.of("clash!"));

        assertThatThrownBy(() -> service.add(add(" A ", 0, 0, null, null, null)))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage("clash!");

        InOrder order = inOrder(locationRepository, nameGuard);
        order.verify(locationRepository).existsByName(" A ");
        order.verify(nameGuard).locationNameClash("A", null);
        verifyNoMoreInteractions(locationRepository, nameGuard);
    }

    @Test
    @DisplayName("add() with a taken name stops before the guard, with the exact message")
    void addTakenName() {
        when(locationRepository.existsByName("A")).thenReturn(true);

        assertThatThrownBy(() -> service.add(add("A", 0, 0, null, null, null)))
                .isExactlyInstanceOf(IllegalArgumentException.class)
                .hasMessage("A location named 'A' already exists");

        verifyNoInteractions(nameGuard, regionRepository);
    }

    @Test
    @DisplayName("add() with an unknown region fails with its id, before sub-region and drive point checks")
    void addUnknownRegion() {
        when(regionRepository.findById(9L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.add(new AddLocationRequest("A", 0, 0, null, null, null, 9L, null, null,
                null, null, null, null, null, null, 3L, "x", null, null)))
                .isExactlyInstanceOf(NoSuchElementException.class).hasMessage("No region with id 9");

        verifyNoInteractions(membership);
    }

    @Test
    @DisplayName("add() checks the region, then the sub-region, then the drive point")
    void addRefusalOrderAfterRegion() {
        RegionEntity off = RegionEntity.builder().id(9L).name("Off").enabled(false).build();
        when(regionRepository.findById(9L)).thenReturn(Optional.of(off));

        assertThatThrownBy(() -> service.add(new AddLocationRequest("A", 0, 0, null, null, null, 9L, null, null,
                null, null, null, null, null, null, 3L, "x", null, null)))
                .isExactlyInstanceOf(RegionStateConflictException.class).hasMessage("Turn Off on first.");

        verifyNoInteractions(membership);
    }

    @Test
    @DisplayName("add() refuses a sub-region before it looks at the drive point")
    void addSubRegionBeforeDrivePoint() {
        when(membership.requireAssignable(3L, null)).thenThrow(new IllegalArgumentException("no sub"));

        assertThatThrownBy(() -> service.add(new AddLocationRequest("A", 0, 0, null, null, null, null, null, null,
                null, null, null, null, null, null, 3L, "x", null, null))).hasMessage("no sub");
    }

    private static Stream<Arguments> badDrivePoints() {
        String together = "A drive point needs a name, a latitude and a longitude together";
        String range = "Drive point coordinates are out of range";
        return Stream.of(
                Arguments.of("x", null, null, together),
                Arguments.of("x", 1.0, null, together),
                Arguments.of(null, 1.0, 1.0, together),
                Arguments.of("  ", 1.0, 1.0, together),
                Arguments.of("x".repeat(121), 1.0, 1.0, "A drive point name must be at most 120 characters"),
                Arguments.of("x", Double.NaN, 1.0, range),
                Arguments.of("x", 1.0, Double.POSITIVE_INFINITY, range),
                Arguments.of("x", 91.0, 1.0, range));
    }

    @ParameterizedTest
    @MethodSource("badDrivePoints")
    @DisplayName("add() refuses a half-given or bad drive point and saves nothing")
    void addBadDrivePoint(String name, Double lat, Double lon, String message) {
        assertThatThrownBy(() -> service.add(new AddLocationRequest("A", 0, 0, null, null, null, null, null, null,
                null, null, null, null, null, null, null, name, lat, lon)))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);

        verify(locationRepository).existsByName("A");
        verifyNoMoreInteractions(locationRepository);
    }

    private static Stream<Arguments> newTypeSets() {
        Set<SolarEventType> both = Set.of(SolarEventType.SUNRISE, SolarEventType.SUNSET);
        Set<LocationType> land = Set.of(LocationType.LANDSCAPE);
        Set<TideType> high = Set.of(TideType.HIGH);
        return Stream.of(
                Arguments.of(null, null, null, both, land, Set.of()),
                Arguments.of(Set.of(), Set.of(), Set.of(), both, land, Set.of()),
                Arguments.of(Set.of(SolarEventType.ALLDAY), Set.of(LocationType.WILDLIFE), high,
                        Set.of(SolarEventType.ALLDAY), Set.of(LocationType.WILDLIFE), Set.of()),
                Arguments.of(null, Set.of(LocationType.SEASCAPE), high, both, Set.of(LocationType.SEASCAPE), high),
                Arguments.of(null, Set.of(LocationType.SEASCAPE), null, both, Set.of(LocationType.SEASCAPE),
                        Set.of()));
    }

    @ParameterizedTest
    @MethodSource("newTypeSets")
    @DisplayName("add() applies the type defaults, and drops tides unless SEASCAPE")
    void addTypeDefaults(Set<SolarEventType> solar, Set<LocationType> location, Set<TideType> tide,
            Set<SolarEventType> wantSolar, Set<LocationType> wantLocation, Set<TideType> wantTide) {
        when(locationRepository.save(argThat((LocationEntity l) -> l != null && "A".equals(l.getName()))))
                .thenAnswer(inv -> inv.getArgument(0));

        LocationEntity saved = service.add(new AddLocationRequest("A", 0, 0, solar, location, tide, null, null,
                null, null, null, null, null, null));

        assertThat(saved.getSolarEventType()).isEqualTo(wantSolar);
        assertThat(saved.getLocationType()).isEqualTo(wantLocation);
        assertThat(saved.getTideType()).isEqualTo(wantTide);
        saved.getSolarEventType().add(SolarEventType.ALLDAY);
        saved.getLocationType().add(LocationType.WATERFALL);
        saved.getTideType().add(TideType.MID);
    }

    @Test
    @DisplayName("add() writes, bumps the epoch, assigns, then fetches tides for a coastal place without extremes")
    void addOrderAfterSave() {
        RegionEntity on = RegionEntity.builder().id(9L).name("On").build();
        when(regionRepository.findById(9L)).thenReturn(Optional.of(on));
        LocationEntity saved = LocationEntity.builder().id(5L).name("A").lat(0).lon(0)
                .tideType(new HashSet<>(Set.of(TideType.HIGH))).build();
        when(locationRepository.save(argThat((LocationEntity l) -> l != null && "A".equals(l.getName()))))
                .thenReturn(saved);
        when(tideService.hasStoredExtremes(5L)).thenReturn(false);

        service.add(new AddLocationRequest("A", 0, 0, null, null, null, 9L, null, null, null, null, null, null,
                null, null, 3L));

        InOrder order = inOrder(locationRepository, membership, tideService);
        order.verify(locationRepository).existsByName("A");
        order.verify(membership).requireAssignable(3L, on);
        order.verify(locationRepository).save(argThat((LocationEntity l) -> l != null && "A".equals(l.getName())));
        order.verify(membership).assign(saved, 3L);
        order.verify(tideService).hasStoredExtremes(5L);
        order.verify(tideService).fetchAndStoreTideExtremes(saved);
        verifyNoMoreInteractions(locationRepository, membership, tideService);
        assertThat(epoch.current()).isOne();
    }

    private LocationEntity existing() {
        LocationEntity location = LocationEntity.builder().id(1L).name("Old").lat(PIN_LAT).lon(PIN_LON)
                .gridLat(PIN_LAT).gridLng(PIN_LON).locationType(new HashSet<>(Set.of(LocationType.LANDSCAPE)))
                .build();
        when(locationRepository.findById(1L)).thenReturn(Optional.of(location));
        return location;
    }

    private void accept(LocationEntity location) {
        when(locationRepository.save(location)).thenReturn(location);
    }

    private static UpdateLocationRequest update(String name, Double lat, Double lon, Set<LocationType> types,
            Long regionId, Integer elevation, Integer floor, Double floorLat, Double floorLng, Boolean clearFloor,
            Double tideLat, Double tideLng, Boolean clearTide, String dpName, Double dpLat, Double dpLon,
            Boolean clearDp) {
        return new UpdateLocationRequest(name, lat, lon, null, types, null, regionId, null, null, elevation, floor,
                floorLat, floorLng, clearFloor, tideLat, tideLng, clearTide, dpName, dpLat, dpLon, clearDp);
    }

    private static UpdateLocationRequest nothing() {
        return update(null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null);
    }

    private static Stream<Arguments> refusedUpdates() {
        double nan = Double.NaN;
        double inf = Double.POSITIVE_INFINITY;
        String height = "Elevation must be between -50 and 1500 metres";
        String floorTogether = "A valley floor needs its height, latitude and longitude together";
        String floorBoth = "Clear the valley floor or set it, not both";
        String tideTogether = "A tide point needs its latitude and longitude together";
        String tideBoth = "Clear the tide point or set it, not both";
        String tideRange = "Tide point coordinates are out of range";
        String floorRange = "Valley floor coordinates are out of range";
        String floorHeight = "Valley floor height must be between -50 and 1500 metres";
        String typed = "A location must have at least one type";
        return Stream.of(
                // latitude wins over longitude, coordinates over types, types over heights
                Arguments.of(update(null, nan, nan, Set.of(), null, 9999, null, null, null, null, null, null, null,
                        null, null, null, null), LAT),
                Arguments.of(update(null, inf, null, null, null, null, null, null, null, null, null, null, null,
                        null, null, null, null), LAT),
                Arguments.of(update(null, -90.0001, null, null, null, null, null, null, null, null, null, null,
                        null, null, null, null, null), LAT),
                Arguments.of(update(null, null, nan, Set.of(), null, null, null, null, null, null, null, null, null,
                        null, null, null, null), LON),
                Arguments.of(update(null, null, -inf, null, null, null, null, null, null, null, null, null, null,
                        null, null, null, null), LON),
                Arguments.of(update(null, null, -180.0001, null, null, null, null, null, null, null, null, null,
                        null, null, null, null, null), LON),
                Arguments.of(update(null, null, null, Set.of(), null, 9999, 1, null, null, null, null, null, null,
                        null, null, null, null), typed),
                Arguments.of(update(null, null, null, null, null, 1501, 1, null, null, null, null, null, null,
                        null, null, null, null), height),
                Arguments.of(update(null, null, null, null, null, -51, null, null, null, null, null, null, null,
                        null, null, null, null), height),
                Arguments.of(update(null, null, null, null, null, null, 1, null, null, null, 1.0, null, null, null,
                        null, null, null), floorTogether),
                Arguments.of(update(null, null, null, null, null, null, null, 1.0, null, null, null, null, null,
                        null, null, null, null), floorTogether),
                Arguments.of(update(null, null, null, null, null, null, null, null, 1.0, null, null, null, null,
                        null, null, null, null), floorTogether),
                Arguments.of(update(null, null, null, null, null, null, 1, 1.0, null, null, null, null, null, null,
                        null, null, null), floorTogether),
                Arguments.of(update(null, null, null, null, null, null, 1, null, null, true, 1.0, null, null, null,
                        null, null, null), floorBoth),
                Arguments.of(update(null, null, null, null, null, null, null, 1.0, null, true, null, null, null,
                        null, null, null, null), floorBoth),
                Arguments.of(update(null, null, null, null, null, null, null, null, 1.0, true, null, null, null,
                        null, null, null, null), floorBoth),
                Arguments.of(update(null, null, null, null, null, null, 1501, nan, nan, null, null, null, null,
                        null, null, null, null), floorHeight),
                Arguments.of(update(null, null, null, null, null, null, 1, nan, 0.0, null, 1.0, null, null, null,
                        null, null, null), floorRange),
                Arguments.of(update(null, null, null, null, null, null, 1, 0.0, inf, null, null, null, null, null,
                        null, null, null), floorRange),
                Arguments.of(update(null, null, null, null, null, null, 1, 0.0, -181.0, null, null, null, null,
                        null, null, null, null), floorRange),
                Arguments.of(update(null, null, null, null, null, null, 1, 0.0, 0.0, null, null, null, null, null,
                        null, null, null), "The valley floor must be within 10 km of the location"),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, 1.0, null, null,
                        "x", null, null, null), tideTogether),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, null, 1.0, null,
                        null, null, null, null), tideTogether),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, 1.0, null, true,
                        "x", null, null, null), tideBoth),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, null, 1.0, true,
                        null, null, null, null), tideBoth),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, nan, 0.0, null,
                        null, null, null, null), tideRange),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, 0.0, 181.0, null,
                        null, null, null, null), tideRange),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, 0.0, 0.0, null,
                        "x", null, null, null), "The tide point must be within 25 km of the location"),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, null, null, null,
                        "x", null, null, null),
                        "A drive point needs a name, a latitude and a longitude together"),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, null, null, null,
                        "x", 55.0, -1.5, true), "Clear the drive point or set it, not both"),
                Arguments.of(update(null, null, null, null, null, null, null, null, null, null, null, null, null,
                        "x", 51.5, -0.1, null), "The drive point must be within 25 km of the location"));
    }

    @ParameterizedTest
    @MethodSource("refusedUpdates")
    @DisplayName("update() refuses with the exact type and message, and saves, bumps and writes nothing")
    void updateRefusals(UpdateLocationRequest request, String message) {
        LocationEntity location = existing();

        assertThatThrownBy(() -> service.update(1L, request))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);

        verify(locationRepository).findById(1L);
        verifyNoMoreInteractions(locationRepository);
        verifyNoInteractions(enrichment, tideService, userDriveTimes, regionDriveTimes);
        assertThat(epoch.current()).isZero();
        assertThat(location.getName()).isEqualTo("Old");
    }

    @Test
    @DisplayName("update() checks the name before the coordinates, and the region before the sub-region")
    void updateRefusalOrderAroundNameAndRegion() {
        existing();
        when(locationRepository.existsByName("Taken")).thenReturn(true);

        assertThatThrownBy(() -> service.update(1L, update("Taken", 99.0, null, null, 9L, null, null, null, null,
                null, null, null, null, null, null, null, null)))
                .hasMessage("A location named 'Taken' already exists.");
        assertThatThrownBy(() -> service.update(1L, update(null, 99.0, null, null, 9L, null, null, null, null,
                null, null, null, null, null, null, null, null))).hasMessage(LAT);
        verifyNoInteractions(regionRepository, membership);
    }

    @Test
    @DisplayName("update() fails with the region id for an unknown region, before the sub-region check")
    void updateUnknownRegion() {
        existing();
        when(regionRepository.findById(9L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.update(1L, new UpdateLocationRequest(null, null, null, null, null, null,
                9L, null, 3L))).isExactlyInstanceOf(NoSuchElementException.class)
                .hasMessage("No region with id 9");

        verifyNoInteractions(membership);
    }

    @Test
    @DisplayName("update() refuses the sub-region before the heights")
    void updateSubRegionBeforeHeights() {
        existing();
        when(membership.requireAssignable(3L, null)).thenThrow(new IllegalArgumentException("no sub"));

        assertThatThrownBy(() -> service.update(1L, new UpdateLocationRequest(null, null, null, null, null, null,
                null, null, 3L, 9999, null, null, null, null))).hasMessage("no sub");
    }

    @Test
    @DisplayName("update() checks the stored tide point against a moved pin before the drive point")
    void updateStoredTidePointBeforeDrivePoint() {
        LocationEntity location = existing();
        location.setTideLat(PIN_LAT);
        location.setTideLng(PIN_LON);

        assertThatThrownBy(() -> service.update(1L, update(null, 56.0, null, null, null, null, null, null, null,
                null, null, null, null, "x", null, null, null)))
                .hasMessage("The tide point must be within 25 km of the location — clear or move it");
    }

    private static Stream<Arguments> pinMovesWithStoredTidePoint() {
        double[] near = GeoUtils.offsetPoint(PIN_LAT, PIN_LON, 0, 24_900);
        double[] far = GeoUtils.offsetPoint(PIN_LAT, PIN_LON, 0, 25_100);
        double[] farEast = GeoUtils.offsetPoint(PIN_LAT, PIN_LON, 90, 25_100);
        return Stream.of(
                Arguments.of(near[0], null, true),
                Arguments.of(far[0], null, false),
                Arguments.of(null, farEast[1], false));
    }

    @ParameterizedTest
    @MethodSource("pinMovesWithStoredTidePoint")
    @DisplayName("update() allows a pin move only while a stored tide point stays within 25 km of it")
    void updatePinMoveWithStoredTidePoint(Double lat, Double lon, boolean allowed) {
        LocationEntity location = existing();
        location.setTideLat(PIN_LAT);
        location.setTideLng(PIN_LON);
        UpdateLocationRequest request = update(null, lat, lon, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null);
        if (allowed) {
            accept(location);
            service.update(1L, request);
            verify(locationRepository).save(location);
        } else {
            assertThatThrownBy(() -> service.update(1L, request)).hasMessageContaining("clear or move it");
            verify(locationRepository, never()).save(location);
        }
    }

    @Test
    @DisplayName("update() leaves a stored tide point that was already too far alone when the pin does not move")
    void updateUnmovedPinKeepsFarTidePoint() {
        LocationEntity location = existing();
        location.setTideLat(57.0);
        location.setTideLng(PIN_LON);
        accept(location);

        service.update(1L, update(null, PIN_LAT, PIN_LON, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null));

        verify(locationRepository).save(location);
    }

    @Test
    @DisplayName("update() ignores the 25 km rule when only one stored tide coordinate exists")
    void updateHalfStoredTidePointIsIgnored() {
        LocationEntity location = existing();
        location.setTideLat(57.0);
        accept(location);

        service.update(1L, update(null, 55.1, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null));

        assertThat(location.getLat()).isEqualTo(55.1);
    }

    @Test
    @DisplayName("update() accepts a new floor and tide point just inside their limits and refuses just outside")
    void updatePlacementLimits() {
        LocationEntity location = existing();
        double[] floorIn = GeoUtils.offsetPoint(PIN_LAT, PIN_LON, 180, 9_990);
        double[] floorOut = GeoUtils.offsetPoint(PIN_LAT, PIN_LON, 180, 10_010);
        double[] tideIn = GeoUtils.offsetPoint(PIN_LAT, PIN_LON, 180, 24_990);
        double[] tideOut = GeoUtils.offsetPoint(PIN_LAT, PIN_LON, 180, 25_010);

        assertThatThrownBy(() -> service.update(1L, update(null, null, null, null, null, null, 1, floorOut[0],
                floorOut[1], null, null, null, null, null, null, null, null))).hasMessageContaining("10 km");
        assertThatThrownBy(() -> service.update(1L, update(null, null, null, null, null, null, null, null, null,
                null, tideOut[0], tideOut[1], null, null, null, null, null))).hasMessageContaining("25 km");
        accept(location);
        service.update(1L, update(null, null, null, null, null, -50, 1500, floorIn[0], floorIn[1], null,
                tideIn[0], tideIn[1], null, null, null, null, null));

        assertThat(location.getValleyFloorMetres()).isEqualTo(1500);
        assertThat(location.getTideLat()).isEqualTo(tideIn[0]);
    }

    @Test
    @DisplayName("update() accepts coordinate limits and zero, and -50 and 0 for the floor height")
    void updateAcceptsLimits() {
        LocationEntity location = existing();
        accept(location);

        service.update(1L, update(null, -90.0, -180.0, null, null, 0, -50, -90.0, -180.0, null, null, null, null,
                null, null, null, null));
        assertThat(location.getValleyFloorMetres()).isEqualTo(-50);
        service.update(1L, update(null, 90.0, 180.0, null, null, null, 0, 90.0, 180.0, null, null, null, null,
                null, null, null, null));

        assertThat(location.getLat()).isEqualTo(90.0);
        assertThat(location.getElevationMetres()).isZero();
    }

    @Test
    @DisplayName("update() revalidates a floor when any one of its three values differs")
    void updateFloorRevalidatedOnAnyDifference() {
        LocationEntity location = existing();
        location.setValleyFloorMetres(10);
        location.setValleyFloorLat(PIN_LAT);
        location.setValleyFloorLng(PIN_LON);

        assertThatThrownBy(() -> service.update(1L, update(null, null, null, null, null, null, 2000, PIN_LAT,
                PIN_LON, null, null, null, null, null, null, null, null))).hasMessageContaining("height");
        assertThatThrownBy(() -> service.update(1L, update(null, null, null, null, null, null, 10, 0.0, PIN_LON,
                null, null, null, null, null, null, null, null))).hasMessageContaining("10 km");
        assertThatThrownBy(() -> service.update(1L, update(null, null, null, null, null, null, 10, PIN_LAT, 0.0,
                null, null, null, null, null, null, null, null))).hasMessageContaining("10 km");
    }

    @Test
    @DisplayName("update() revalidates a tide point when either coordinate differs")
    void updateTidePointRevalidatedOnAnyDifference() {
        LocationEntity location = existing();
        location.setTideLat(PIN_LAT);
        location.setTideLng(PIN_LON);

        assertThatThrownBy(() -> service.update(1L, update(null, null, null, null, null, null, null, null, null,
                null, 0.0, PIN_LON, null, null, null, null, null))).hasMessageContaining("25 km");
        assertThatThrownBy(() -> service.update(1L, update(null, null, null, null, null, null, null, null, null,
                null, PIN_LAT, 0.0, null, null, null, null, null))).hasMessageContaining("25 km");
    }

    @Test
    @DisplayName("update() keeps a stored valley floor that is unchanged even when its height is out of range")
    void updateUnchangedFloorIsNotRevalidated() {
        LocationEntity location = existing();
        location.setValleyFloorMetres(5000);
        location.setValleyFloorLat(0.0);
        location.setValleyFloorLng(0.0);
        location.setTideLat(0.0);
        location.setTideLng(0.0);
        accept(location);

        service.update(1L, update(null, null, null, null, null, null, 5000, 0.0, 0.0, null, 0.0, 0.0, null, null,
                null, null, null));

        verify(locationRepository).save(location);
    }

    @Test
    @DisplayName("update() with clear flags false changes nothing stored and still saves once")
    void updateClearFlagsFalse() {
        LocationEntity location = existing();
        location.setValleyFloorMetres(5);
        location.setTideLat(PIN_LAT);
        location.setTideLng(PIN_LON);
        location.setDrivePointName("p");
        location.setDrivePointLat(PIN_LAT);
        location.setDrivePointLon(PIN_LON);
        accept(location);

        service.update(1L, update(null, null, null, null, null, null, null, null, null, false, null, null, false,
                null, null, null, false));

        assertThat(location.getValleyFloorMetres()).isEqualTo(5);
        assertThat(location.getTideLat()).isEqualTo(PIN_LAT);
        assertThat(location.getDrivePointName()).isEqualTo("p");
        verify(locationRepository).findById(1L);
        verify(locationRepository).save(location);
        verifyNoMoreInteractions(locationRepository);
    }

    @Test
    @DisplayName("update() clearDrivePoint without a stored point writes nothing")
    void updateClearWithoutDrivePoint() {
        LocationEntity location = existing();
        accept(location);

        service.update(1L, update(null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, true));

        verify(locationRepository).findById(1L);
        verify(locationRepository).save(location);
        verifyNoMoreInteractions(locationRepository);
    }

    @Test
    @DisplayName("update() renames trimmed, ignores a same, blank or null name, and leaves a padded same name")
    void updateRenames() {
        LocationEntity location = existing();
        accept(location);
        for (String name : new String[] {null, "", "  ", "Old"}) {
            service.update(1L, update(name, null, null, null, null, null, null, null, null, null, null, null, null,
                    null, null, null, null));
        }
        verifyNoInteractions(nameGuard);
        when(locationRepository.existsByName("Old")).thenReturn(true);

        assertThatThrownBy(() -> service.update(1L, update(" Old ", null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null)))
                .hasMessage("A location named 'Old' already exists.");
        assertThat(location.getName()).isEqualTo("Old");
    }

    @Test
    @DisplayName("update() of a type list without tides keeps tides while SEASCAPE stays")
    void updateTypesKeepTidesWhileSeascape() {
        LocationEntity location = existing();
        location.setTideType(new HashSet<>(Set.of(TideType.LOW)));
        location.setLocationType(new HashSet<>(Set.of(LocationType.LANDSCAPE)));
        accept(location);
        when(tideService.hasStoredExtremes(1L)).thenReturn(true);

        service.update(1L, new UpdateLocationRequest(null, null, null, null, Set.of(LocationType.SEASCAPE), null,
                null));
        assertThat(location.getTideType()).containsExactly(TideType.LOW);
    }

    @Test
    @DisplayName("update() tides without types on a non-SEASCAPE place are emptied")
    void updateTidesOnInlandAreEmptied() {
        LocationEntity location = existing();
        accept(location);

        service.update(1L, new UpdateLocationRequest(null, null, null, null, null, Set.of(TideType.HIGH), null));

        assertThat(location.getTideType()).isEmpty();
    }

    @Test
    @DisplayName("update() calls the repository, the writers and the tide service in this order")
    void updateOrderOfWork() {
        LocationEntity location = existing();
        location.setTideType(new HashSet<>(Set.of(TideType.HIGH)));
        RegionEntity on = RegionEntity.builder().id(9L).name("On").build();
        when(regionRepository.findById(9L)).thenReturn(Optional.of(on));
        when(locationRepository.existsByName("New")).thenReturn(false);
        when(enrichment.fetchGridCell(55.01, -1.5)).thenReturn(new double[] {1.0, 2.0});
        accept(location);
        when(tideService.hasStoredExtremes(1L)).thenReturn(true);

        service.update(1L, new UpdateLocationRequest(" New ", 55.01, null, Set.of(SolarEventType.SUNSET), null,
                null, 9L, null, 3L, null, null, null, null, null, null, null, null, "p", 55.02, -1.5, null));

        InOrder order = inOrder(locationRepository, regionRepository, nameGuard, membership, enrichment,
                userDriveTimes, regionDriveTimes, tideService);
        order.verify(locationRepository).findById(1L);
        order.verify(locationRepository).existsByName("New");
        order.verify(nameGuard).locationNameClash("New", 1L);
        order.verify(regionRepository).findById(9L);
        order.verify(membership).requireAssignable(3L, on);
        order.verify(enrichment).fetchGridCell(55.01, -1.5);
        order.verify(locationRepository).save(location);
        order.verify(locationRepository).updateDrivePoint(1L, "p", 55.02, -1.5);
        order.verify(locationRepository).updateDriveTargetChangedAt(1L, location.getDriveTargetChangedAt());
        order.verify(userDriveTimes).clearForLocation(1L);
        order.verify(regionDriveTimes).clearForLocation(1L);
        order.verify(membership).reconcileRegion(location);
        order.verify(membership).assign(location, 3L);
        order.verify(tideService).hasStoredExtremes(1L);
        order.verify(tideService).fetchAndStoreTideExtremesInNewTransaction(location);
        verifyNoMoreInteractions(locationRepository, regionRepository, membership, userDriveTimes,
                regionDriveTimes);
        assertThat(location.getGridLat()).isEqualTo(1.0);
        assertThat(epoch.current()).isOne();
    }

    @Test
    @DisplayName("a rolled-back update never re-reads tides")
    void rollbackSkipsTideReread() {
        LocationEntity location = existing();
        location.setTideType(new HashSet<>(Set.of(TideType.HIGH)));
        accept(location);
        when(tideService.hasStoredExtremes(1L)).thenReturn(true);
        TransactionSynchronizationManager.initSynchronization();
        try {
            service.update(1L, new UpdateLocationRequest(null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null, 55.01, -1.5, null));
            List<TransactionSynchronization> synchronizations =
                    TransactionSynchronizationManager.getSynchronizations();
            synchronizations.forEach(s -> s.afterCompletion(TransactionSynchronization.STATUS_ROLLED_BACK));
        } finally {
            TransactionSynchronizationManager.clear();
        }

        verify(tideService, never()).fetchAndStoreTideExtremesInNewTransaction(location);
    }

    @Test
    @DisplayName("setEnabled() and resetFailures() call the scoped writes in order, with the exact messages")
    void enableAndResetCallOrder() {
        LocationEntity location = existing();
        location.setEnabled(false);
        location.setDisabledReason("auto");
        when(locationRepository.findByName("Old")).thenReturn(Optional.of(location));

        service.setEnabled(1L, true);

        InOrder order = inOrder(locationRepository);
        order.verify(locationRepository).findById(1L);
        order.verify(locationRepository).updateEnabled(1L, true);
        order.verify(locationRepository).updateDriveTargetChangedAt(1L, location.getDriveTargetChangedAt());
        order.verify(locationRepository).clearFailureState(1L);
        location.setEnabled(false);
        location.setDisabledReason("auto");
        service.resetFailures("Old");
        order.verify(locationRepository).findByName("Old");
        order.verify(locationRepository).updateEnabled(1L, true);
        order.verify(locationRepository).updateDriveTargetChangedAt(1L, location.getDriveTargetChangedAt());
        order.verify(locationRepository).clearFailureState(1L);
        verifyNoMoreInteractions(locationRepository);
        assertThat(epoch.current()).isEqualTo(2);
    }

    @Test
    @DisplayName("resetFailures() of a still-enabled place with a reason does not stamp the drive target")
    void resetOfEnabledPlaceWithReasonKeepsDriveTarget() {
        LocationEntity location = LocationEntity.builder().id(1L).name("Old").disabledReason("auto").build();
        when(locationRepository.findByName("Old")).thenReturn(Optional.of(location));

        service.resetFailures("Old");

        InOrder order = inOrder(locationRepository);
        order.verify(locationRepository).findByName("Old");
        order.verify(locationRepository).updateEnabled(1L, true);
        order.verify(locationRepository).clearFailureState(1L);
        verifyNoMoreInteractions(locationRepository);
    }

    @Test
    @DisplayName("findById and findByName give their exact messages")
    void notFoundMessages() {
        when(locationRepository.findById(9L)).thenReturn(Optional.empty());
        when(locationRepository.findByName("x")).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.update(9L, nothing()))
                .isExactlyInstanceOf(NoSuchElementException.class).hasMessage("No location with id 9");
        assertThatThrownBy(() -> service.resetFailures("x"))
                .isExactlyInstanceOf(NoSuchElementException.class).hasMessage("No location named 'x'");
    }
}
