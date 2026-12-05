package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.service.BriefingSlotBuilder.HorizonLayers;
import com.gregochr.goldenhour.service.BriefingSlotBuilder.HourSample;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for the named steps {@link BriefingSlotBuilder#buildSlot} is split into.
 */
@ExtendWith(MockitoExtension.class)
class BriefingSlotBuilderStepsTest {

    private static final LocalDate DAY = LocalDate.of(2026, 3, 25);
    private static final LocalDateTime SUNSET = LocalDateTime.of(2026, 3, 25, 18, 0);

    @Mock
    private SolarService solarService;
    @Mock
    private LocationService locationService;
    @Mock
    private TideFactDeriver tideFactDeriver;
    @Mock
    private TideExtremeRepository tideExtremeRepository;
    @Mock
    private EclipseSightAssembler eclipseSightAssembler;

    private BriefingSlotBuilder slotBuilder;

    @BeforeEach
    void setUp() {
        slotBuilder = new BriefingSlotBuilder(solarService, locationService, tideFactDeriver,
                new BriefingVerdictEvaluator(), new WoodlandVerdictEvaluator(),
                tideExtremeRepository, eclipseSightAssembler);
    }

    private static List<Integer> ints(Integer... values) {
        return new ArrayList<>(List.of(values));
    }

    private static List<Double> doubles(Double... values) {
        return new ArrayList<>(List.of(values));
    }

    /** A 24-hour block starting at local midnight of {@link #DAY}; callers override what they test. */
    private static OpenMeteoForecastResponse.Hourly dayOfHours() {
        OpenMeteoForecastResponse.Hourly h = new OpenMeteoForecastResponse.Hourly();
        List<String> times = new ArrayList<>();
        List<Integer> low = new ArrayList<>();
        List<Integer> mid = new ArrayList<>();
        List<Integer> high = new ArrayList<>();
        List<Double> precip = new ArrayList<>();
        List<Double> visibility = new ArrayList<>();
        List<Integer> humidity = new ArrayList<>();
        List<Double> wind = new ArrayList<>();
        for (int i = 0; i < 24; i++) {
            times.add(DAY.atStartOfDay().plusHours(i).toString());
            low.add(20);
            mid.add(30);
            high.add(40);
            precip.add(0.0);
            visibility.add(15000.0);
            humidity.add(70);
            wind.add(5.0);
        }
        h.setTime(times);
        h.setCloudCoverLow(low);
        h.setCloudCoverMid(mid);
        h.setCloudCoverHigh(high);
        h.setPrecipitation(precip);
        h.setVisibility(visibility);
        h.setRelativeHumidity2m(humidity);
        h.setWindSpeed10m(wind);
        return h;
    }

    private static OpenMeteoForecastResponse responseOf(OpenMeteoForecastResponse.Hourly hourly) {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(hourly);
        return response;
    }

    private static LocationEntity inland() {
        return LocationEntity.builder()
                .id(7L).name("Hill").lat(54.8).lon(-1.6)
                .locationType(Set.of(LocationType.LANDSCAPE))
                .tideType(Set.of()).solarEventType(Set.of())
                .enabled(true).createdAt(LocalDateTime.of(2026, 1, 1, 0, 0)).build();
    }

    @Nested
    @DisplayName("HourSample.at")
    class HourSampleTests {

        @Test
        @DisplayName("reads every value at the index, rounding precip and wind half-up to 2 places "
                + "and truncating visibility")
        void readsEveryValue() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.setCloudCoverLow(ints(11, 12, 13));
            h.setCloudCoverMid(ints(21, 22, 23));
            h.setCloudCoverHigh(ints(31, 32, 33));
            h.setPrecipitation(doubles(0.0, 0.0, 0.125));
            h.setVisibility(doubles(1.0, 1.0, 12345.9));
            h.setRelativeHumidity2m(ints(50, 60, 71));
            h.setTemperature2m(doubles(1.0, 2.0, 3.5));
            h.setApparentTemperature(doubles(0.0, 0.0, -1.5));
            h.setWeatherCode(ints(0, 1, 61));
            h.setWindSpeed10m(doubles(0.0, 0.0, 3.456));

            assertThat(HourSample.at(h, 2)).isEqualTo(new HourSample(13, 23, 33,
                    new BigDecimal("0.13"), 12345, 71, 3.5, -1.5, 61, new BigDecimal("3.46")));
        }

        @Test
        @DisplayName("null optional lists read mid and high cloud as 0 and the rest as null")
        void nullOptionalLists() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.setCloudCoverMid(null);
            h.setCloudCoverHigh(null);

            assertThat(HourSample.at(h, 5)).isEqualTo(new HourSample(20, 0, 0,
                    new BigDecimal("0.00"), 15000, 70, null, null, null, new BigDecimal("5.00")));
        }

        @Test
        @DisplayName("optional lists shorter than the index read as absent, not as an error")
        void shortOptionalLists() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.setCloudCoverMid(ints(99));
            h.setCloudCoverHigh(ints(98));
            h.setTemperature2m(doubles(4.0));
            h.setApparentTemperature(doubles(3.0));
            h.setWeatherCode(ints(3));

            assertThat(HourSample.at(h, 1)).isEqualTo(new HourSample(20, 0, 0,
                    new BigDecimal("0.00"), 15000, 70, null, null, null, new BigDecimal("5.00")));
        }

        @Test
        @DisplayName("an optional list that covers the index is read, at the boundary index")
        void optionalListsAtTheBoundary() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.setCloudCoverMid(ints(10, 55));
            h.setCloudCoverHigh(ints(10, 66));
            h.setTemperature2m(doubles(1.0, 7.25));
            h.setApparentTemperature(doubles(1.0, 6.5));
            h.setWeatherCode(ints(1, 95));

            assertThat(HourSample.at(h, 1)).isEqualTo(new HourSample(20, 55, 66,
                    new BigDecimal("0.00"), 15000, 70, 7.25, 6.5, 95, new BigDecimal("5.00")));
        }
    }

    @Nested
    @DisplayName("HorizonLayers.at")
    class HorizonLayersTests {

        private OpenMeteoForecastResponse cloudOnly(int low, int mid, int high) {
            OpenMeteoForecastResponse.Hourly h = new OpenMeteoForecastResponse.Hourly();
            h.setCloudCoverLow(ints(0, low));
            h.setCloudCoverMid(ints(0, mid));
            h.setCloudCoverHigh(ints(0, high));
            return responseOf(h);
        }

        @Test
        @DisplayName("no responses at all gives five nulls")
        void noResponses() {
            assertThat(HorizonLayers.at(null, null, 1))
                    .isEqualTo(new HorizonLayers(null, null, null, null, null));
        }

        @Test
        @DisplayName("sun side only fills the three sun-side layers")
        void sunSideOnly() {
            assertThat(HorizonLayers.at(cloudOnly(11, 22, 33), null, 1))
                    .isEqualTo(new HorizonLayers(11, 22, 33, null, null));
        }

        @Test
        @DisplayName("anti-sun only fills just mid and high, and never its low")
        void antiSunOnly() {
            assertThat(HorizonLayers.at(null, cloudOnly(44, 55, 66), 1))
                    .isEqualTo(new HorizonLayers(null, null, null, 55, 66));
        }

        @Test
        @DisplayName("both responses fill all five, each from its own forecast")
        void both() {
            assertThat(HorizonLayers.at(cloudOnly(11, 22, 33), cloudOnly(44, 55, 66), 1))
                    .isEqualTo(new HorizonLayers(11, 22, 33, 55, 66));
        }
    }

    @Nested
    @DisplayName("the sky verdict chain through buildSlot")
    class JudgeTests {

        private BriefingSlot build(LocationEntity loc, OpenMeteoForecastResponse.Hourly hourly) {
            when(solarService.sunsetUtc(loc.getLat(), loc.getLon(), DAY)).thenReturn(SUNSET);
            when(locationService.isCoastal(loc)).thenReturn(false);
            return slotBuilder.buildSlot(
                    new BriefingSlotBuilder.LocationWeather(loc, responseOf(hourly)), DAY,
                    TargetType.SUNSET);
        }

        @Test
        @DisplayName("GO demoted by a building low-cloud trend is MARGINAL and flags 'Cloud building'")
        void buildingTrendDemotesGoAndFlags() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.getCloudCoverLow().set(16, 10);
            h.getCloudCoverLow().set(17, 30);
            h.getCloudCoverLow().set(18, 45);

            BriefingSlot slot = build(inland(), h);

            assertThat(slot.verdict()).isEqualTo(Verdict.MARGINAL);
            assertThat(slot.flags()).contains("Cloud building");
        }

        @Test
        @DisplayName("a clearing trend leaves GO alone and raises no 'Cloud building' flag")
        void clearingTrendKeepsGo() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.getCloudCoverLow().set(16, 45);
            h.getCloudCoverLow().set(17, 30);
            h.getCloudCoverLow().set(18, 10);

            BriefingSlot slot = build(inland(), h);

            assertThat(slot.verdict()).isEqualTo(Verdict.GO);
            assertThat(slot.flags()).doesNotContain("Cloud building");
        }

        @Test
        @DisplayName("a verdict already MARGINAL before the trend never claims the building flag")
        void alreadyMarginalDoesNotClaimBuilding() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.getCloudCoverLow().set(16, 10);
            h.getCloudCoverLow().set(17, 30);
            h.getCloudCoverLow().set(18, 55);

            BriefingSlot slot = build(inland(), h);

            assertThat(slot.verdict()).isEqualTo(Verdict.MARGINAL);
            assertThat(slot.flags()).doesNotContain("Cloud building");
        }

        @Test
        @DisplayName("an inland slot carries TideInfo.NONE and asks the tide deriver nothing")
        void inlandSlotHasNoTide() {
            BriefingSlot slot = build(inland(), dayOfHours());

            assertThat(slot.tide()).isEqualTo(BriefingSlot.TideInfo.NONE);
            verifyNoInteractions(tideFactDeriver);
        }
    }
}
