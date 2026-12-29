package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.TideDerivation;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.service.BriefingSlotBuilder.HorizonLayers;
import com.gregochr.goldenhour.service.BriefingSlotBuilder.HourSample;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mockito;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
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
            h.setWindDirection10m(ints(10, 20, 250));
            h.setPrecipitationProbability(ints(5, 15, 65));

            assertThat(HourSample.at(h, 2)).isEqualTo(new HourSample(13, 23, 33,
                    new BigDecimal("0.13"), 12345, 71, 3.5, -1.5, 61, new BigDecimal("3.46"), 250, 65));
        }

        @Test
        @DisplayName("null optional lists read mid and high cloud as 0 and the rest as null")
        void nullOptionalLists() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.setCloudCoverMid(null);
            h.setCloudCoverHigh(null);

            assertThat(HourSample.at(h, 5)).isEqualTo(new HourSample(20, 0, 0,
                    new BigDecimal("0.00"), 15000, 70, null, null, null, new BigDecimal("5.00"), null, null));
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
                    new BigDecimal("0.00"), 15000, 70, null, null, null, new BigDecimal("5.00"), null, null));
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
                    new BigDecimal("0.00"), 15000, 70, 7.25, 6.5, 95, new BigDecimal("5.00"), null, null));
        }
    }

    @Nested
    @DisplayName("HourSample.at wind direction and rain chance")
    class HourSampleWindAndRainTests {

        @Test
        @DisplayName("a null element reads as null, never 0")
        void nullElements() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.setWindDirection10m(new ArrayList<>(java.util.Arrays.asList(90, null)));
            h.setPrecipitationProbability(new ArrayList<>(java.util.Arrays.asList(40, null)));

            HourSample sample = HourSample.at(h, 1);

            assertThat(sample.windDirection()).isNull();
            assertThat(sample.precipProbability()).isNull();
        }

        @Test
        @DisplayName("a list shorter than the index reads as null")
        void shortLists() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.setWindDirection10m(ints(90));
            h.setPrecipitationProbability(ints(40));

            HourSample sample = HourSample.at(h, 1);

            assertThat(sample.windDirection()).isNull();
            assertThat(sample.precipProbability()).isNull();
        }

        @Test
        @DisplayName("zero is a reading, not absence")
        void zeroIsKept() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.setWindDirection10m(ints(0, 0));
            h.setPrecipitationProbability(ints(0, 0));

            HourSample sample = HourSample.at(h, 1);

            assertThat(sample.windDirection()).isZero();
            assertThat(sample.precipProbability()).isZero();
        }
    }

    @Nested
    @DisplayName("HorizonLayers.at")
    class HorizonLayersTests {

        private static final String HOUR = "2026-03-25T18:00";

        private OpenMeteoForecastResponse cloudOnly(int low, int mid, int high) {
            OpenMeteoForecastResponse.Hourly h = new OpenMeteoForecastResponse.Hourly();
            h.setTime(List.of("2026-03-25T17:00", HOUR));
            h.setCloudCoverLow(ints(0, low));
            h.setCloudCoverMid(ints(0, mid));
            h.setCloudCoverHigh(ints(0, high));
            return responseOf(h);
        }

        @Test
        @DisplayName("no responses at all gives five nulls")
        void noResponses() {
            assertThat(HorizonLayers.at(null, null, HOUR))
                    .isEqualTo(new HorizonLayers(null, null, null, null, null));
        }

        @Test
        @DisplayName("sun side only fills the three sun-side layers")
        void sunSideOnly() {
            assertThat(HorizonLayers.at(cloudOnly(11, 22, 33), null, HOUR))
                    .isEqualTo(new HorizonLayers(11, 22, 33, null, null));
        }

        @Test
        @DisplayName("anti-sun only fills just mid and high, and never its low")
        void antiSunOnly() {
            assertThat(HorizonLayers.at(null, cloudOnly(44, 55, 66), HOUR))
                    .isEqualTo(new HorizonLayers(null, null, null, 55, 66));
        }

        @Test
        @DisplayName("both responses fill all five, each from its own forecast")
        void both() {
            assertThat(HorizonLayers.at(cloudOnly(11, 22, 33), cloudOnly(44, 55, 66), HOUR))
                    .isEqualTo(new HorizonLayers(11, 22, 33, 55, 66));
        }

        @Test
        @DisplayName("a response without the hour, or without a time list, reads as absent")
        void hourNotHeld() {
            OpenMeteoForecastResponse noTimes = cloudOnly(44, 55, 66);
            noTimes.getHourly().setTime(null);

            assertThat(HorizonLayers.at(cloudOnly(11, 22, 33), noTimes, "2026-03-26T18:00"))
                    .isEqualTo(new HorizonLayers(null, null, null, null, null));
            assertThat(HorizonLayers.at(new OpenMeteoForecastResponse(), noTimes, HOUR))
                    .isEqualTo(new HorizonLayers(null, null, null, null, null));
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

    @Nested
    @DisplayName("the coastal tide override through buildSlot")
    class CoastalOverrideTests {

        private LocationEntity coastalLoc() {
            return LocationEntity.builder()
                    .id(8L).name("Bay").lat(55.6).lon(-1.7)
                    .locationType(Set.of(LocationType.SEASCAPE))
                    .tideType(Set.of(TideType.HIGH)).solarEventType(Set.of())
                    .enabled(true).createdAt(LocalDateTime.of(2026, 1, 1, 0, 0)).build();
        }

        private TideDerivation derived(TideState state, boolean aligned) {
            return new TideDerivation(state, null, null, null, null, aligned, false, null, null,
                    LunarTideType.REGULAR_TIDE, "NEW_MOON", null, false, false, null, null, null);
        }

        private BriefingSlot build(Optional<TideDerivation> derivation,
                OpenMeteoForecastResponse.Hourly hourly) {
            LocationEntity loc = coastalLoc();
            when(solarService.sunsetUtc(loc.getLat(), loc.getLon(), DAY)).thenReturn(SUNSET);
            when(locationService.isCoastal(loc)).thenReturn(true);
            when(tideFactDeriver.derive(8L, SUNSET, Set.of(TideType.HIGH), 55.6, -1.7,
                    TargetType.SUNSET, null)).thenReturn(derivation);
            return slotBuilder.buildSlot(
                    new BriefingSlotBuilder.LocationWeather(loc, responseOf(hourly)), DAY,
                    TargetType.SUNSET);
        }

        @Test
        @DisplayName("GO weather with the tide not aligned is STANDDOWN and flags 'Tide not aligned'")
        void notAlignedStandsDown() {
            BriefingSlot slot = build(Optional.of(derived(TideState.LOW, false)), dayOfHours());

            assertThat(slot.verdict()).isEqualTo(Verdict.STANDDOWN);
            assertThat(slot.flags()).contains("Tide not aligned");
        }

        @Test
        @DisplayName("GO weather with the tide aligned stays GO and raises no 'Tide not aligned' flag")
        void alignedStaysGo() {
            BriefingSlot slot = build(Optional.of(derived(TideState.HIGH, true)), dayOfHours());

            assertThat(slot.verdict()).isEqualTo(Verdict.GO);
            assertThat(slot.flags()).doesNotContain("Tide not aligned");
        }

        private TideDerivation derived(boolean aligned, boolean widened, boolean good) {
            return new TideDerivation(TideState.MID, null, null, null, null, aligned, widened, null, null,
                    LunarTideType.REGULAR_TIDE, "NEW_MOON", null, false, false, null, null, null, null,
                    good, good ? 10.0 : 60.0);
        }

        @Test
        @DisplayName("GO weather with the tide good by level only stays GO, unflagged, and serves tideGood")
        void goodByLevelStaysGo() {
            BriefingSlot slot = build(Optional.of(derived(false, false, true)), dayOfHours());

            assertThat(slot.verdict()).isEqualTo(Verdict.GO);
            assertThat(slot.flags()).doesNotContain("Tide not aligned", "Tide aligned");
            assertThat(slot.tide().tideGood()).isTrue();
            assertThat(slot.tide().tideAligned()).isFalse();
        }

        @Test
        @DisplayName("a near miss that is not good still stands down")
        void nearMissStandsDown() {
            BriefingSlot slot = build(Optional.of(derived(false, true, false)), dayOfHours());

            assertThat(slot.verdict()).isEqualTo(Verdict.STANDDOWN);
            assertThat(slot.flags()).contains("Tide not aligned");
            assertThat(slot.tide().tideGood()).isFalse();
        }

        @Test
        @DisplayName("a poor tide stands down")
        void poorStandsDown() {
            BriefingSlot slot = build(Optional.of(derived(false, false, false)), dayOfHours());

            assertThat(slot.verdict()).isEqualTo(Verdict.STANDDOWN);
            assertThat(slot.flags()).contains("Tide not aligned");
        }

        @Test
        @DisplayName("no derivable tide leaves the weather verdict intact")
        void noTideKeepsWeatherVerdict() {
            BriefingSlot slot = build(Optional.empty(), dayOfHours());

            assertThat(slot.verdict()).isEqualTo(Verdict.GO);
            assertThat(slot.flags()).doesNotContain("Tide not aligned");
        }

        @Test
        @DisplayName("a weather STANDDOWN with the tide not aligned stays STANDDOWN without the tide flag")
        void weatherStandDownDoesNotClaimTheTide() {
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.getVisibility().set(18, 3000.0);

            BriefingSlot slot = build(Optional.of(derived(TideState.LOW, false)), h);

            assertThat(slot.verdict()).isEqualTo(Verdict.STANDDOWN);
            assertThat(slot.flags()).doesNotContain("Tide not aligned");
        }
    }

    @Nested
    @DisplayName("buildWoodlandSlot field mapping")
    class WoodlandMappingTests {

        @Test
        @DisplayName("every sampled value lands in its own weather field and in the right metric slot")
        void distinctValuesLandInTheirOwnFields() {
            WoodlandVerdictEvaluator woodland = Mockito.mock(WoodlandVerdictEvaluator.class);
            BriefingSlotBuilder builder = new BriefingSlotBuilder(solarService, locationService,
                    tideFactDeriver, new BriefingVerdictEvaluator(), woodland,
                    tideExtremeRepository, eclipseSightAssembler);
            LocationEntity wood = LocationEntity.builder()
                    .id(9L).name("Wood").lat(54.7).lon(-1.5)
                    .locationType(Set.of(LocationType.WOODLAND))
                    .tideType(Set.of()).solarEventType(Set.of())
                    .enabled(true).createdAt(LocalDateTime.of(2026, 1, 1, 0, 0)).build();
            OpenMeteoForecastResponse.Hourly h = dayOfHours();
            h.getCloudCoverLow().set(18, 11);
            h.getCloudCoverMid().set(18, 22);
            h.getCloudCoverHigh().set(18, 33);
            h.getPrecipitation().set(18, 1.5);
            h.getVisibility().set(18, 8000.0);
            h.getRelativeHumidity2m().set(18, 64);
            h.setTemperature2m(new ArrayList<>(java.util.Collections.nCopies(24, 7.5)));
            h.setApparentTemperature(new ArrayList<>(java.util.Collections.nCopies(24, 3.5)));
            h.setWeatherCode(new ArrayList<>(java.util.Collections.nCopies(24, 61)));
            h.getWindSpeed10m().set(18, 4.25);
            WoodlandVerdictEvaluator.WoodlandMetrics metrics =
                    new WoodlandVerdictEvaluator.WoodlandMetrics(
                            11, 22, 8000, new BigDecimal("1.50"), new BigDecimal("4.25"));
            when(solarService.sunsetUtc(54.7, -1.5, DAY)).thenReturn(SUNSET);
            when(woodland.determineVerdict(metrics)).thenReturn(Verdict.MARGINAL);
            when(woodland.buildFlags(metrics)).thenReturn(List.of("woodland flag"));

            BriefingSlot slot = builder.buildSlot(
                    new BriefingSlotBuilder.LocationWeather(wood, responseOf(h)), DAY,
                    TargetType.SUNSET);

            assertThat(slot.verdict()).isEqualTo(Verdict.MARGINAL);
            assertThat(slot.flags()).containsExactly("woodland flag");
            assertThat(slot.weather()).isEqualTo(new BriefingSlot.WeatherConditions(
                    11, new BigDecimal("1.50"), 8000, 64, 7.5, 3.5, 61, new BigDecimal("4.25"),
                    22, 33));
        }
    }
}
