package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.exception.DrivePointTooFarException;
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
import org.junit.jupiter.params.provider.ValueSource;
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

import static com.gregochr.goldenhour.service.LocationRequests.update;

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
    private ParkingSpotService parkingSpots;
    @Mock
    private PlaceSeasonService placeSeasons;
    @Mock
    private SeasonCalendar seasonCalendar;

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
                membership, epoch, userDriveTimes, regionDriveTimes, parkingSpots,
                placeSeasons, seasonCalendar);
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
        assertThat(saved.getLon()).isEqualTo(request.lon());
        assertThat(saved.getGridLat()).isEqualTo(request.gridLat());
        assertThat(saved.getGridLng()).isEqualTo(request.gridLng());
        assertThat(saved.getSkyBrightnessSqm()).isEqualTo(request.skyBrightnessSqm());
    }

    @Test
    @DisplayName("add() checks the trimmed name against the locations, then asks the guard about it")
    void addNameChecksOrder() {
        when(locationRepository.existsByName("A")).thenReturn(false);
        when(nameGuard.locationNameClash("A", null)).thenReturn(Optional.of("clash!"));

        assertThatThrownBy(() -> service.add(add(" A ", 0, 0, null, null, null)))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage("clash!");

        InOrder order = inOrder(locationRepository, nameGuard);
        order.verify(locationRepository).existsByName("A");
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

    private static AddLocationRequest regionSubAndHalfDrivePoint() {
        return LocationRequests.add("A", 0, 0).region(9L).subRegion(3L).drivePoint("x", null, null).build();
    }

    @Test
    @DisplayName("add() with an unknown region fails with its id, before sub-region and drive point checks")
    void addUnknownRegion() {
        when(regionRepository.findById(9L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.add(regionSubAndHalfDrivePoint()))
                .isExactlyInstanceOf(NoSuchElementException.class).hasMessage("No region with id 9");

        verifyNoInteractions(membership);
    }

    @Test
    @DisplayName("add() checks the region, then the sub-region, then the drive point")
    void addRefusalOrderAfterRegion() {
        RegionEntity off = RegionEntity.builder().id(9L).name("Off").enabled(false).build();
        when(regionRepository.findById(9L)).thenReturn(Optional.of(off));

        assertThatThrownBy(() -> service.add(regionSubAndHalfDrivePoint()))
                .isExactlyInstanceOf(RegionStateConflictException.class).hasMessage("Turn Off on first.");

        verifyNoInteractions(membership);
    }

    @Test
    @DisplayName("add() refuses a sub-region before it looks at the drive point")
    void addSubRegionBeforeDrivePoint() {
        when(membership.requireAssignable(3L, null)).thenThrow(new IllegalArgumentException("no sub"));

        AddLocationRequest request = LocationRequests.add("A", 0, 0).subRegion(3L).drivePoint("x", null, null)
                .build();

        assertThatThrownBy(() -> service.add(request)).hasMessage("no sub");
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
        AddLocationRequest request = LocationRequests.add("A", 0, 0).drivePoint(name, lat, lon).build();

        assertThatThrownBy(() -> service.add(request))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);

        verify(locationRepository).existsByName("A");
        verifyNoMoreInteractions(locationRepository);
    }

    private static Stream<Arguments> newTypeSets() {
        Set<SolarEventType> both = Set.of(SolarEventType.SUNRISE, SolarEventType.SUNSET);
        Set<LocationType> land = Set.of(LocationType.LANDSCAPE);
        Set<TideType> high = Set.of(TideType.HIGH);
        return Stream.of(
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
                refused(update().lat(nan).lon(nan).types(Set.of()).elevation(9999), LAT),
                refused(update().lat(inf), LAT),
                refused(update().lat(-90.0001), LAT),
                refused(update().lon(nan).types(Set.of()), LON),
                refused(update().lon(-inf), LON),
                refused(update().lon(-180.0001), LON),
                refused(update().types(Set.of()).elevation(9999).floor(1, null, null), typed),
                refused(update().elevation(1501).floor(1, null, null), height),
                refused(update().elevation(-51), height),
                refused(update().floor(1, null, null).tidePoint(1.0, null), floorTogether),
                refused(update().floor(null, 1.0, null), floorTogether),
                refused(update().floor(null, null, 1.0), floorTogether),
                refused(update().floor(1, 1.0, null), floorTogether),
                refused(update().floor(1, null, null).clearFloor(true).tidePoint(1.0, null), floorBoth),
                refused(update().floor(null, 1.0, null).clearFloor(true), floorBoth),
                refused(update().floor(null, null, 1.0).clearFloor(true), floorBoth),
                refused(update().floor(1501, nan, nan), floorHeight),
                refused(update().floor(1, nan, 0.0).tidePoint(1.0, null), floorRange),
                refused(update().floor(1, 0.0, inf), floorRange),
                refused(update().floor(1, 0.0, -181.0), floorRange),
                refused(update().floor(1, 0.0, 0.0), "The valley floor must be within 10 km of the location"),
                refused(update().tidePoint(1.0, null).drivePoint("x", null, null), tideTogether),
                refused(update().tidePoint(null, 1.0), tideTogether),
                refused(update().tidePoint(1.0, null).clearTide(true).drivePoint("x", null, null), tideBoth),
                refused(update().tidePoint(null, 1.0).clearTide(true), tideBoth),
                refused(update().tidePoint(nan, 0.0), tideRange),
                refused(update().tidePoint(0.0, 181.0), tideRange),
                refused(update().tidePoint(0.0, 0.0).drivePoint("x", null, null),
                        "The tide point must be within 25 km of the location"),
                refused(update().drivePoint("x", null, null),
                        "A drive point needs a name, a latitude and a longitude together"),
                // a half-given point is refused even alongside clearDrivePoint
                refused(update().drivePoint("x", null, null).clearDrive(true),
                        "A drive point needs a name, a latitude and a longitude together"),
                refused(update().drivePoint("x", 55.0, -1.5).clearDrive(true),
                        "Clear the drive point or set it, not both"),
                refused(update().drivePoint("x", 51.5, -0.1),
                        "The drive point must be within 25 km of the location"));
    }

    private static Arguments refused(LocationRequests.Update request, String message) {
        return Arguments.of(request.build(), message);
    }

    @ParameterizedTest
    @MethodSource("refusedUpdates")
    @DisplayName("update() refuses with the exact type and message, and saves, bumps and writes nothing")
    void updateRefusals(UpdateLocationRequest request, String message) {
        // A far drive point is its own class, so the answer can name the field; every other refusal is the plain one.
        Class<?> type = message.startsWith("The drive point must be within")
                ? DrivePointTooFarException.class : IllegalArgumentException.class;
        LocationEntity location = existing();

        assertThatThrownBy(() -> service.update(1L, request))
                .isExactlyInstanceOf(type).hasMessage(message);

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

        UpdateLocationRequest takenName = update().name("Taken").lat(99.0).region(9L).build();
        UpdateLocationRequest badPin = update().lat(99.0).region(9L).build();

        assertThatThrownBy(() -> service.update(1L, takenName)).hasMessage("A location named 'Taken' already exists.");
        assertThatThrownBy(() -> service.update(1L, badPin)).hasMessage(LAT);
        verifyNoInteractions(regionRepository, membership);
    }

    @Test
    @DisplayName("update() fails with the region id for an unknown region, before the sub-region check")
    void updateUnknownRegion() {
        existing();
        when(regionRepository.findById(9L)).thenReturn(Optional.empty());

        UpdateLocationRequest request = update().region(9L).subRegion(3L).build();

        assertThatThrownBy(() -> service.update(1L, request)).isExactlyInstanceOf(NoSuchElementException.class)
                .hasMessage("No region with id 9");

        verifyNoInteractions(membership);
    }

    @Test
    @DisplayName("update() refuses the sub-region before the heights")
    void updateSubRegionBeforeHeights() {
        existing();
        when(membership.requireAssignable(3L, null)).thenThrow(new IllegalArgumentException("no sub"));

        UpdateLocationRequest request = update().subRegion(3L).elevation(9999).build();

        assertThatThrownBy(() -> service.update(1L, request)).hasMessage("no sub");
    }

    @Test
    @DisplayName("update() checks the stored tide point against a moved pin before the drive point")
    void updateStoredTidePointBeforeDrivePoint() {
        LocationEntity location = existing();
        location.setTideLat(PIN_LAT);
        location.setTideLng(PIN_LON);

        UpdateLocationRequest request = update().lat(56.0).drivePoint("x", null, null).build();

        assertThatThrownBy(() -> service.update(1L, request))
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
        UpdateLocationRequest request = update().lat(lat).lon(lon).build();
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

        service.update(1L, update().lat(PIN_LAT).lon(PIN_LON).build());

        verify(locationRepository).save(location);
    }

    @Test
    @DisplayName("update() ignores the 25 km rule when only one stored tide coordinate exists")
    void updateHalfStoredTidePointIsIgnored() {
        LocationEntity location = existing();
        location.setTideLat(57.0);
        accept(location);

        service.update(1L, update().lat(55.1).build());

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

        UpdateLocationRequest farFloor = update().floor(1, floorOut[0], floorOut[1]).build();
        UpdateLocationRequest farTide = update().tidePoint(tideOut[0], tideOut[1]).build();

        assertThatThrownBy(() -> service.update(1L, farFloor)).hasMessageContaining("10 km");
        assertThatThrownBy(() -> service.update(1L, farTide)).hasMessageContaining("25 km");
        accept(location);
        service.update(1L, update().elevation(-50).floor(1500, floorIn[0], floorIn[1])
                .tidePoint(tideIn[0], tideIn[1]).build());

        assertThat(location.getValleyFloorMetres()).isEqualTo(1500);
        assertThat(location.getTideLat()).isEqualTo(tideIn[0]);
    }

    @Test
    @DisplayName("update() accepts coordinate limits and zero, and -50 and 0 for the floor height")
    void updateAcceptsLimits() {
        LocationEntity location = existing();
        accept(location);

        service.update(1L, update().lat(-90.0).lon(-180.0).elevation(0).floor(-50, -90.0, -180.0).build());
        assertThat(location.getValleyFloorMetres()).isEqualTo(-50);
        service.update(1L, update().lat(90.0).lon(180.0).floor(0, 90.0, 180.0).build());

        assertThat(location.getLat()).isEqualTo(90.0);
        assertThat(location.getElevationMetres()).isZero();
    }

    private static Stream<Arguments> changedStoredValues() {
        return Stream.of(
                refused(update().floor(2000, PIN_LAT, PIN_LON), "height"),
                refused(update().floor(10, 0.0, PIN_LON), "10 km"),
                refused(update().floor(10, PIN_LAT, 0.0), "10 km"),
                refused(update().tidePoint(0.0, PIN_LON), "25 km"),
                refused(update().tidePoint(PIN_LAT, 0.0), "25 km"));
    }

    @ParameterizedTest
    @MethodSource("changedStoredValues")
    @DisplayName("update() revalidates a floor or tide point when any one of its values differs from the stored")
    void updateRevalidatesOnAnyDifference(UpdateLocationRequest request, String fragment) {
        LocationEntity location = existing();
        location.setValleyFloorMetres(10);
        location.setValleyFloorLat(PIN_LAT);
        location.setValleyFloorLng(PIN_LON);
        location.setTideLat(PIN_LAT);
        location.setTideLng(PIN_LON);

        assertThatThrownBy(() -> service.update(1L, request)).hasMessageContaining(fragment);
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

        service.update(1L, update().floor(5000, 0.0, 0.0).tidePoint(0.0, 0.0).build());

        verify(locationRepository).save(location);
        assertThat(location.getValleyFloorMetres()).isEqualTo(5000);
        assertThat(location.getValleyFloorLat()).isZero();
        assertThat(location.getValleyFloorLng()).isZero();
        assertThat(location.getTideLat()).isZero();
        assertThat(location.getTideLng()).isZero();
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

        service.update(1L, update().clearFloor(false).clearTide(false).clearDrive(false).build());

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

        service.update(1L, update().clearDrive(true).build());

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
            service.update(1L, update().name(name).build());
        }
        verifyNoInteractions(nameGuard);
        when(locationRepository.existsByName("Old")).thenReturn(true);

        UpdateLocationRequest padded = update().name(" Old ").build();

        assertThatThrownBy(() -> service.update(1L, padded))
                .hasMessage("A location named 'Old' already exists.");
        assertThat(location.getName()).isEqualTo("Old");
    }

    @Test
    @DisplayName("update() of a type list without tides keeps the stored tides while SEASCAPE stays")
    void updateTypesKeepTidesWhileSeascape() {
        LocationEntity location = existing();
        location.setTideType(new HashSet<>(Set.of(TideType.LOW)));
        location.setLocationType(new HashSet<>(Set.of(LocationType.SEASCAPE)));
        accept(location);
        when(tideService.hasStoredExtremes(1L)).thenReturn(true);

        service.update(1L, update().types(Set.of(LocationType.SEASCAPE, LocationType.WOODLAND)).build());
        assertThat(location.getTideType()).containsExactly(TideType.LOW);
    }

    @Test
    @DisplayName("update() tides without types on a non-SEASCAPE place are emptied")
    void updateTidesOnInlandAreEmptied() {
        LocationEntity location = existing();
        accept(location);

        service.update(1L, update().tides(Set.of(TideType.HIGH)).build());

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

        service.update(1L, update().name(" New ").lat(55.01).solar(Set.of(SolarEventType.SUNSET)).region(9L)
                .subRegion(3L).drivePoint("p", 55.02, -1.5).build());

        InOrder order = inOrder(locationRepository, regionRepository, nameGuard, membership, enrichment,
                userDriveTimes, regionDriveTimes, tideService);
        order.verify(locationRepository).findById(1L);
        order.verify(locationRepository).existsByName("New");
        order.verify(nameGuard).locationNameClash("New", 1L);
        order.verify(regionRepository).findById(9L);
        order.verify(membership).requireAssignable(3L, on);
        order.verify(enrichment).fetchGridCell(55.01, -1.5);
        order.verify(locationRepository).save(location);
        order.verify(locationRepository).updateDrivePoint(1L, "p", 55.02, -1.5, null);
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
            service.update(1L, update().tidePoint(55.01, -1.5).build());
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
    @DisplayName("update() measures a stored drive point that the request leaves alone against the moved pin")
    void updateChecksUntouchedDrivePointAgainstMovedPin() {
        LocationEntity location = existing();
        location.setDrivePointName("p");
        location.setDrivePointLat(PIN_LAT + 0.01);
        location.setDrivePointLon(PIN_LON);
        UpdateLocationRequest request = update().lat(PIN_LAT + 1).build();

        assertThatThrownBy(() -> service.update(1L, request))
                .isExactlyInstanceOf(DrivePointTooFarException.class)
                .hasMessage("The drive point must be within 25 km of the location");

        verify(locationRepository, never()).save(location);
    }

    @Test
    @DisplayName("add() saves the name trimmed")
    void addSavesTrimmedName() {
        when(locationRepository.save(argThat((LocationEntity l) -> l != null && "A".equals(l.getName()))))
                .thenAnswer(inv -> inv.getArgument(0));

        LocationEntity saved = service.add(LocationRequests.add(" A ", 0, 0).build());

        assertThat(saved.getName()).isEqualTo("A");
    }

    @Test
    @DisplayName("add() of a name that differs only by spaces from a stored one is a clash, naming the stored one")
    void addPaddedDuplicate() {
        when(locationRepository.existsByName("A")).thenReturn(true);
        AddLocationRequest request = LocationRequests.add("  A ", 0, 0).build();

        assertThatThrownBy(() -> service.add(request))
                .isExactlyInstanceOf(IllegalArgumentException.class)
                .hasMessage("A location named 'A' already exists");

        verify(locationRepository).existsByName("A");
        verifyNoMoreInteractions(locationRepository);
    }

    @Test
    @DisplayName("add() refuses a name of control characters only, which would be stored empty")
    void addControlCharacterName() {
        AddLocationRequest request = LocationRequests.add("\u0001 \u0002", 0, 0).build();

        assertThatThrownBy(() -> service.add(request)).hasMessage("Location name must not be blank");

        verifyNoInteractions(locationRepository, nameGuard);
    }

    @ParameterizedTest
    @ValueSource(ints = {-51, 1501})
    @DisplayName("add() refuses an elevation outside -50..1500 as update() does, before any repository call")
    void addRefusesElevationOutOfRange(int metres) {
        AddLocationRequest request = LocationRequests.add("A", 0, 0).elevation(metres).build();

        assertThatThrownBy(() -> service.add(request))
                .isExactlyInstanceOf(IllegalArgumentException.class)
                .hasMessage("Elevation must be between -50 and 1500 metres");

        verifyNoInteractions(locationRepository, nameGuard, regionRepository);
    }

    @ParameterizedTest
    @ValueSource(ints = {-50, 0, 1500})
    @DisplayName("add() accepts an elevation at the limits")
    void addAcceptsElevationLimits(int metres) {
        when(locationRepository.save(argThat((LocationEntity l) -> l != null && "A".equals(l.getName()))))
                .thenAnswer(inv -> inv.getArgument(0));

        LocationEntity saved = service.add(LocationRequests.add("A", 0, 0).elevation(metres).build());

        assertThat(saved.getElevationMetres()).isEqualTo(metres);
    }

    @Test
    @DisplayName("update() accepts a restated out-of-range stored elevation and still refuses a changed one")
    void updateRestatedElevation() {
        LocationEntity location = existing();
        location.setElevationMetres(2000);
        UpdateLocationRequest changed = update().elevation(2001).build();

        assertThatThrownBy(() -> service.update(1L, changed))
                .hasMessage("Elevation must be between -50 and 1500 metres");
        accept(location);
        service.update(1L, update().elevation(2000).build());

        assertThat(location.getElevationMetres()).isEqualTo(2000);
        verify(locationRepository).save(location);
    }

    @Test
    @DisplayName("update() gives the entity its own changeable copy of the request's solar set")
    void updateCopiesSolarSet() {
        LocationEntity location = existing();
        accept(location);
        UpdateLocationRequest request = update().solar(Set.of(SolarEventType.SUNSET)).build();

        service.update(1L, request);

        assertThat(location.getSolarEventType()).isNotSameAs(request.solarEventTypes())
                .containsExactly(SolarEventType.SUNSET);
        location.getSolarEventType().add(SolarEventType.SUNRISE);
        assertThat(request.solarEventTypes()).containsExactly(SolarEventType.SUNSET);
    }

    @Test
    @DisplayName("findById and findByName give their exact messages")
    void notFoundMessages() {
        when(locationRepository.findById(9L)).thenReturn(Optional.empty());
        when(locationRepository.findByName("x")).thenReturn(Optional.empty());

        UpdateLocationRequest nothing = update().build();

        assertThatThrownBy(() -> service.update(9L, nothing))
                .isExactlyInstanceOf(NoSuchElementException.class).hasMessage("No location with id 9");
        assertThatThrownBy(() -> service.resetFailures("x"))
                .isExactlyInstanceOf(NoSuchElementException.class).hasMessage("No location named 'x'");
    }
}
