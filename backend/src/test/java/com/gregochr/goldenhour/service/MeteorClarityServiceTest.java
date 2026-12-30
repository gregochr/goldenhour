package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.MeteorClarity;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link MeteorClarityService} — the per-briefing overhead-clarity scan that only
 * fetches on shower-peak nights and counts how many dark-sky locations are clear overhead.
 */
@ExtendWith(MockitoExtension.class)
class MeteorClarityServiceTest {

    private static final LocalDate PERSEIDS_PEAK = LocalDate.of(2026, 8, 12);
    /** The deep-night sample hour: solar-midnight UTC on the morning after the peak evening. */
    private static final String PEAK_HOUR = "2026-08-13T00:00";

    @Mock
    private OverheadCloudSampler overheadCloudSampler;

    @Mock
    private LocationRepository locationRepository;

    private MeteorClarityService service;

    @BeforeEach
    void setUp() {
        service = new MeteorClarityService(overheadCloudSampler, locationRepository, MeteorPeakCalendars.empty());
    }

    private static LocationEntity darkSky(long id) {
        return LocationEntity.builder().id(id).name("L" + id).lat(50.0 + id).lon(-1.5).build();
    }

    @Test
    @DisplayName("no shower peak in the window: caches empty and makes no fetch")
    void refresh_noPeakInWindow_emptyNoFetch() {
        service.refresh(List.of(), List.of(
                LocalDate.of(2026, 6, 17), LocalDate.of(2026, 6, 18), LocalDate.of(2026, 6, 19)));

        assertThat(service.getCached().byNight()).isEmpty();
        verifyNoInteractions(overheadCloudSampler, locationRepository);
    }

    @Test
    @DisplayName("no nights at all: caches empty and makes no fetch")
    void refresh_noNights_emptyNoFetch() {
        service.refresh(List.of(), List.of());

        assertThat(service.getCached().byNight()).isEmpty();
        verifyNoInteractions(overheadCloudSampler, locationRepository);
    }

    @Test
    @DisplayName("two peaks in one window: each gets its own deep-night hour and count, in date order")
    void refresh_twoPeaks_oneHourEach() {
        LocationEntity clear = darkSky(1);
        LocationEntity cloudy = darkSky(2);
        List<LocationEntity> darkSky = List.of(clear, cloudy);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(darkSky);
        when(overheadCloudSampler.sample(eq(darkSky), eq(List.of("2026-11-18T00:00", "2026-12-15T00:00"))))
                .thenReturn(Map.of(clear, new int[]{10, 90}, cloudy, new int[]{20, 95}));

        // Passed out of order: the scan runs from the earliest to the latest night.
        service.refresh(List.of(), List.of(LocalDate.of(2026, 12, 14), LocalDate.of(2026, 11, 17)));

        assertThat(service.getCached().forNight(LocalDate.of(2026, 11, 17)).orElseThrow().clearLocationCount())
                .isEqualTo(2);
        assertThat(service.getCached().forNight(LocalDate.of(2026, 12, 14)).orElseThrow().clearLocationCount())
                .isZero();
    }

    @Test
    @DisplayName("shower peak in window: counts dark-sky locations clear overhead at the peak hour")
    void refresh_showerPeak_countsClearOverhead() {
        LocationEntity clear1 = darkSky(1);
        LocationEntity cloudy = darkSky(2);
        LocationEntity clear2 = darkSky(3);
        List<LocationEntity> darkSky = List.of(clear1, cloudy, clear2);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(darkSky);
        // Below 75 = clear; the eq() on the hour key pins that we sample the peak night's deep hour.
        when(overheadCloudSampler.sample(eq(darkSky), eq(List.of(PEAK_HOUR)))).thenReturn(Map.of(
                clear1, new int[]{40}, cloudy, new int[]{80}, clear2, new int[]{20}));

        service.refresh(List.of(), List.of(LocalDate.of(2026, 8, 11), PERSEIDS_PEAK, LocalDate.of(2026, 8, 13)));

        MeteorClarity.NightClarity night = service.getCached().forNight(PERSEIDS_PEAK).orElseThrow();
        assertThat(night.clearLocationCount()).isEqualTo(2);   // 40 and 20 are below the 75 threshold
        assertThat(night.totalDarkSkyCount()).isEqualTo(3);
    }

    @Test
    @DisplayName("exactly at the clear threshold (75) is not clear (boundary)")
    void refresh_thresholdBoundary() {
        LocationEntity at75 = darkSky(1);
        LocationEntity just74 = darkSky(2);
        List<LocationEntity> darkSky = List.of(at75, just74);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(darkSky);
        when(overheadCloudSampler.sample(eq(darkSky), eq(List.of(PEAK_HOUR)))).thenReturn(Map.of(
                at75, new int[]{75}, just74, new int[]{74}));

        service.refresh(List.of(), List.of(PERSEIDS_PEAK));

        assertThat(service.getCached().forNight(PERSEIDS_PEAK).orElseThrow().clearLocationCount())
                .isEqualTo(1);   // only the 74 counts; 75 is not below the threshold
    }

    @Test
    @DisplayName("shower peak but no dark-sky locations: caches empty, no fetch")
    void refresh_peakButNoDarkSky_empty() {
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of());

        service.refresh(List.of(), List.of(PERSEIDS_PEAK));

        assertThat(service.getCached().byNight()).isEmpty();
        verifyNoInteractions(overheadCloudSampler);
    }

    @Test
    @DisplayName("every cell held: the peak's own night hour is read and nothing is sampled")
    void refresh_allCellsHeld_noSample() {
        LocationEntity clear = darkSky(1);
        LocationEntity cloudy = darkSky(2);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(clear, cloudy));

        service.refresh(List.of(held(clear, 10, 30, 0), held(cloudy, 40, 35, 0)), List.of(PERSEIDS_PEAK));

        verifyNoInteractions(overheadCloudSampler);
        MeteorClarity.NightClarity night = service.getCached().forNight(PERSEIDS_PEAK).orElseThrow();
        // 10+30 = 40 is clear, 40+35 = 75 is not; the hour before (all 100) is never read.
        assertThat(night.clearLocationCount()).isEqualTo(1);
        assertThat(night.totalDarkSkyCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("places in one unheld cell are sampled once and share the answer")
    void refresh_missingCell_sampledOnce() {
        LocationEntity heldPlace = darkSky(1);
        LocationEntity first = darkSky(2);
        LocationEntity second = darkSky(3);
        for (LocationEntity loc : List.of(first, second)) {
            loc.setGridLat(55.0);
            loc.setGridLng(-2.0);
        }
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue())
                .thenReturn(List.of(heldPlace, first, second));
        when(overheadCloudSampler.sample(eq(List.of(first)), eq(List.of(PEAK_HOUR))))
                .thenReturn(Map.of(first, new int[]{10}));

        service.refresh(List.of(held(heldPlace, 90, 0, 0)), List.of(PERSEIDS_PEAK));

        MeteorClarity.NightClarity night = service.getCached().forNight(PERSEIDS_PEAK).orElseThrow();
        assertThat(night.clearLocationCount()).isEqualTo(2);
        assertThat(night.totalDarkSkyCount()).isEqualTo(3);
    }

    @Test
    @DisplayName("a held forecast missing the hour, a layer or a value is sampled instead")
    void refresh_partialHeld_sampled() {
        LocationEntity nullValue = darkSky(1);
        LocationEntity noLayer = darkSky(2);
        LocationEntity noHour = darkSky(3);
        LocationEntity noForecast = darkSky(4);
        BriefingSlotBuilder.LocationWeather withNull = held(nullValue, 0, 0, 0);
        withNull.forecast().getHourly().setCloudCoverMid(java.util.Arrays.asList(100, null));
        BriefingSlotBuilder.LocationWeather withoutLayer = held(noLayer, 0, 0, 0);
        withoutLayer.forecast().getHourly().setCloudCoverHigh(null);
        BriefingSlotBuilder.LocationWeather withoutHour = held(noHour, 0, 0, 0);
        withoutHour.forecast().getHourly().setTime(List.of("2026-08-12T23:00"));
        List<LocationEntity> darkSky = List.of(nullValue, noLayer, noHour, noForecast);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(darkSky);
        when(overheadCloudSampler.sample(eq(darkSky), eq(List.of(PEAK_HOUR)))).thenReturn(Map.of(
                nullValue, new int[]{90}, noLayer, new int[]{90}, noHour, new int[]{90},
                noForecast, new int[]{10}));

        service.refresh(List.of(withNull, withoutLayer, withoutHour,
                new BriefingSlotBuilder.LocationWeather(noForecast, null)), List.of(PERSEIDS_PEAK));

        assertThat(service.getCached().forNight(PERSEIDS_PEAK).orElseThrow().clearLocationCount())
                .isEqualTo(1);
    }

    /** A forecast with an overcast 23:00 and the given layers at the peak hour. */
    private static BriefingSlotBuilder.LocationWeather held(LocationEntity loc, int low, int mid, int high) {
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(List.of("2026-08-12T23:00", PEAK_HOUR));
        hourly.setCloudCoverLow(List.of(100, low));
        hourly.setCloudCoverMid(List.of(100, mid));
        hourly.setCloudCoverHigh(List.of(100, high));
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(hourly);
        return new BriefingSlotBuilder.LocationWeather(loc, response);
    }

    @Test
    @DisplayName("getCached is EMPTY before any refresh")
    void getCached_beforeRefresh_empty() {
        assertThat(service.getCached()).isSameAs(MeteorClarity.EMPTY);
    }
}
