package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.OpenRouteServiceClient;
import com.gregochr.goldenhour.client.OpenRouteServiceClient.RouteProbe;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.exception.NoRoadRouteException;
import com.gregochr.goldenhour.model.UpdateLocationRequest;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.service.DriveRoutabilityGuard.Routability;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Arrays;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for the named steps {@link DriveRoutabilityGuard} splits its probe reading and its update checks into,
 * one case per branch.
 */
@ExtendWith(MockitoExtension.class)
class DriveRoutabilityGuardStepsTest {

    private static final long REGION_ID = 9L;
    private static final long OTHER_REGION_ID = 4L;
    private static final long LOCATION_ID = 7L;
    private static final double BASE_LAT = 54.6;
    private static final double BASE_LON = -3.13;
    private static final double PIN_LAT = 54.5275;
    private static final double PIN_LON = -3.0162;
    private static final double DP_LAT = 54.5442;
    private static final double DP_LON = -2.9505;
    private static final int TWO_DESTINATIONS = 2;

    @Mock
    private OpenRouteServiceClient orsClient;

    @Mock
    private RegionRepository regionRepository;

    @Mock
    private LocationService locationService;

    @Mock
    private ParkingSpotService parkingSpotService;

    private DriveRoutabilityGuard guard;

    @BeforeEach
    void setUp() {
        guard = new DriveRoutabilityGuard(orsClient, regionRepository, locationService, parkingSpotService);
    }

    private static Optional<RouteProbe> probe(List<Double> durations, List<Boolean> snapped) {
        return Optional.of(new RouteProbe(durations, snapped));
    }

    private static RegionEntity region(long id) {
        return RegionEntity.builder().id(id).name("Region " + id).enabled(true).baseName("Base " + id)
                .baseLat(BASE_LAT).baseLon(BASE_LON).build();
    }

    private LocationEntity stored(boolean withDrivePoint, Long regionId) {
        LocationEntity.LocationEntityBuilder builder = LocationEntity.builder()
                .id(LOCATION_ID).name("Helvellyn").lat(PIN_LAT).lon(PIN_LON);
        if (regionId != null) {
            builder.region(region(regionId));
        }
        if (withDrivePoint) {
            builder.drivePointName("Glenridding").drivePointLat(DP_LAT).drivePointLon(DP_LON);
        }
        LocationEntity location = builder.build();
        when(locationService.findById(LOCATION_ID)).thenReturn(location);
        return location;
    }

    private static UpdateLocationRequest update(Double lat, Double lon, Long regionId, String dpName, Double dpLat,
            Double dpLon, Boolean clear) {
        return new UpdateLocationRequest(null, lat, lon, null, null, null, regionId, null, null, null, null, null,
                null, null, null, null, null, dpName, dpLat, dpLon, clear);
    }

    private static boolean targetIs(List<double[]> dests, double lat, double lon) {
        return dests != null && dests.size() == TWO_DESTINATIONS
                && Arrays.equals(dests.get(0), DriveRoutabilityGuard.CONTROL_DESTINATION)
                && dests.get(1)[0] == lat && dests.get(1)[1] == lon;
    }

    private void routeFrom(long regionId, double lat, double lon, Optional<RouteProbe> answer) {
        when(regionRepository.findById(regionId)).thenReturn(Optional.of(region(regionId)));
        when(orsClient.probe(eq(BASE_LAT), eq(BASE_LON), argThat(dests -> targetIs(dests, lat, lon)),
                eq(DriveRoutabilityGuard.PERMIT_TIMEOUT))).thenReturn(answer);
    }

    @Nested
    @DisplayName("reading an ORS answer")
    class ReadProbe {

        @Test
        @DisplayName("no answer at all is UNAVAILABLE")
        void emptyAnswer_isUnavailable() {
            assertThat(DriveRoutabilityGuard.readProbe(Optional.empty(), TWO_DESTINATIONS))
                    .isEqualTo(Routability.UNAVAILABLE);
        }

        @Test
        @DisplayName("one duration for two destinations is UNAVAILABLE")
        void shortAnswer_isUnavailable() {
            assertThat(DriveRoutabilityGuard.readProbe(probe(List.of(5400.0), List.of(true)), TWO_DESTINATIONS))
                    .isEqualTo(Routability.UNAVAILABLE);
        }

        @Test
        @DisplayName("a null control duration is UNAVAILABLE and the control's snapped flag is never read")
        void nullControlDuration_isUnavailable() {
            assertThat(DriveRoutabilityGuard.readProbe(
                    probe(Arrays.asList(null, 2700.0), Arrays.asList(null, true)), TWO_DESTINATIONS))
                    .isEqualTo(Routability.UNAVAILABLE);
        }

        @Test
        @DisplayName("a control with a duration that is not snapped is UNAVAILABLE")
        void unsnappedControl_isUnavailable() {
            assertThat(DriveRoutabilityGuard.readProbe(
                    probe(List.of(5400.0, 2700.0), List.of(false, true)), TWO_DESTINATIONS))
                    .isEqualTo(Routability.UNAVAILABLE);
        }

        @Test
        @DisplayName("a routed control and a target ORS could not place is UNROUTABLE")
        void unsnappedTarget_isUnroutable() {
            assertThat(DriveRoutabilityGuard.readProbe(
                    probe(Arrays.asList(5400.0, null), List.of(true, false)), TWO_DESTINATIONS))
                    .isEqualTo(Routability.UNROUTABLE);
        }

        @Test
        @DisplayName("a snapped target with no duration is UNAVAILABLE")
        void snappedTargetWithoutDuration_isUnavailable() {
            assertThat(DriveRoutabilityGuard.readProbe(
                    probe(Arrays.asList(5400.0, null), List.of(true, true)), TWO_DESTINATIONS))
                    .isEqualTo(Routability.UNAVAILABLE);
        }

        @Test
        @DisplayName("a snapped target with a duration is ROUTABLE")
        void snappedTargetWithDuration_isRoutable() {
            assertThat(DriveRoutabilityGuard.readProbe(
                    probe(List.of(5400.0, 2700.0), List.of(true, true)), TWO_DESTINATIONS))
                    .isEqualTo(Routability.ROUTABLE);
        }

        @Test
        @DisplayName("extra entries beyond the destinations are ignored")
        void longerAnswer_readsFirstTwo() {
            assertThat(DriveRoutabilityGuard.readProbe(
                    probe(List.of(5400.0, 2700.0, 1.0), List.of(true, true, false)), TWO_DESTINATIONS))
                    .isEqualTo(Routability.ROUTABLE);
        }
    }

    @Nested
    @DisplayName("the update steps")
    class UpdateSteps {

        @Test
        @DisplayName("moving only the longitude of a place with no drive point checks the stored latitude")
        void moveLongitudeOnly_checksTheNewPin() {
            stored(false, REGION_ID);
            routeFrom(REGION_ID, PIN_LAT, -3.1, probe(Arrays.asList(5400.0, null), List.of(true, false)));

            assertThatThrownBy(() -> guard.requireRoutableOnUpdate(LOCATION_ID,
                    update(null, -3.1, null, null, null, null, null)))
                    .isInstanceOf(NoRoadRouteException.class)
                    .hasMessage(DriveRoutabilityGuard.PIN_MESSAGE);
        }

        @Test
        @DisplayName("a move on latitude alone, with the same longitude, is still a move")
        void moveLatitudeOnly_isAMove() {
            stored(false, REGION_ID);
            routeFrom(REGION_ID, 54.6, PIN_LON, probe(List.of(5400.0, 2700.0), List.of(true, true)));

            assertThatCode(() -> guard.requireRoutableOnUpdate(LOCATION_ID,
                    update(54.6, PIN_LON, null, null, null, null, null))).doesNotThrowAnyException();

            verify(orsClient).probe(eq(BASE_LAT), eq(BASE_LON), argThat(dests -> targetIs(dests, 54.6, PIN_LON)),
                    eq(DriveRoutabilityGuard.PERMIT_TIMEOUT));
        }

        @Test
        @DisplayName("the region named in the request wins over the stored place's own region")
        void requestRegion_winsOverStoredRegion() {
            stored(false, REGION_ID);
            routeFrom(OTHER_REGION_ID, 54.6, PIN_LON, probe(Arrays.asList(5400.0, null), List.of(true, false)));

            assertThatThrownBy(() -> guard.requireRoutableOnUpdate(LOCATION_ID,
                    update(54.6, null, OTHER_REGION_ID, null, null, null, null)))
                    .isInstanceOf(NoRoadRouteException.class)
                    .hasMessage(DriveRoutabilityGuard.PIN_MESSAGE);

            verify(regionRepository).findById(OTHER_REGION_ID);
        }

        @Test
        @DisplayName("clearing a drive point on a place with no region and no base anywhere asks nothing")
        void clearWithoutAnyBase_asksOrsNothing() {
            stored(true, null);
            when(regionRepository.findAll()).thenReturn(List.of());

            assertThatCode(() -> guard.requireRoutableOnUpdate(LOCATION_ID,
                    update(null, null, null, null, null, null, true))).doesNotThrowAnyException();

            verifyNoInteractions(orsClient);
        }

        @Test
        @DisplayName("a changed drive point is refused with the drive point sentence, not the pin one")
        void changedDrivePoint_isRefusedWithItsOwnSentence() {
            stored(true, REGION_ID);
            routeFrom(REGION_ID, DP_LAT + 0.001, DP_LON, probe(Arrays.asList(5400.0, null), List.of(true, false)));

            assertThatThrownBy(() -> guard.requireRoutableOnUpdate(LOCATION_ID,
                    update(null, null, null, "Glenridding", DP_LAT + 0.001, DP_LON, null)))
                    .isInstanceOf(NoRoadRouteException.class)
                    .hasMessage(DriveRoutabilityGuard.DRIVE_POINT_MESSAGE);
        }

        @Test
        @DisplayName("a drive point restated with a new pin latitude is range-checked against that latitude")
        void drivePointAgainstNewPin_isRangeChecked() {
            stored(false, REGION_ID);

            assertThatThrownBy(() -> guard.requireRoutableOnUpdate(LOCATION_ID,
                    update(55.5, null, null, "Glenridding", DP_LAT, DP_LON, null)))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessage("The drive point must be within 25 km of the location");

            verifyNoInteractions(orsClient);
        }

        @Test
        @DisplayName("setting and clearing together is refused before the stored place is read")
        void setAndClear_isRefusedBeforeAnyRead() {
            assertThatThrownBy(() -> guard.requireRoutableOnUpdate(LOCATION_ID,
                    update(null, null, null, "Glenridding", DP_LAT, DP_LON, true)))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessage("Clear the drive point or set it, not both");

            verifyNoInteractions(locationService, orsClient, regionRepository);
        }

        @Test
        @DisplayName("an explicit false clear flag with nothing else reads nothing and asks nothing")
        void falseClearFlag_asksNothing() {
            assertThatCode(() -> guard.requireRoutableOnUpdate(LOCATION_ID,
                    update(null, null, null, null, null, null, false))).doesNotThrowAnyException();

            verifyNoInteractions(locationService, orsClient, regionRepository);
        }
    }
}
