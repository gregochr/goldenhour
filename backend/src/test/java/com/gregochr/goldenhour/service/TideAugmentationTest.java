package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideStatisticalSize;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CoastalParameters;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.StormSurgeBreakdown;
import com.gregochr.goldenhour.model.TideContext;
import com.gregochr.goldenhour.model.TideDerivation;
import com.gregochr.goldenhour.model.TideRiskLevel;
import com.gregochr.goldenhour.model.TideSnapshot;
import com.gregochr.goldenhour.model.TideStats;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins {@link TideAugmentation}: the derivation to snapshot mapping, the context flag, the coastal id filter, and
 * each branch of the storm surge enrichment with the exact figures handed to the surge service.
 */
@ExtendWith(MockitoExtension.class)
class TideAugmentationTest {

    private static final CoastalParameters COASTAL = new CoastalParameters(80, 250_000, 30, true);
    private static final LocalDateTime HIGH = LocalDateTime.of(2026, 3, 30, 19, 15);
    private static final LocalDateTime LOW = LocalDateTime.of(2026, 3, 30, 13, 0);
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 3, 30, 18, 30);
    private static final Set<TideType> TYPES = Set.of(TideType.HIGH);

    @Mock
    private TideService tideService;
    @Mock
    private TideFactDeriver tideFactDeriver;
    @Mock
    private WeatherAugmentedTideService surgeService;
    @Mock
    private SurgeCalibrationLogger calibrationLogger;
    @Mock
    private TideExtremeSnapshot extremes;

    private TideAugmentation tide;
    private ListAppender<ILoggingEvent> logs;
    private Logger logger;
    private Level originalLevel;

    @BeforeEach
    void setUp() {
        tide = new TideAugmentation(tideService, tideFactDeriver, surgeService, calibrationLogger);
        logs = new ListAppender<>();
        logs.start();
        logger = (Logger) LoggerFactory.getLogger(ForecastDataAugmentor.class);
        logger.addAppender(logs);
        originalLevel = logger.getLevel();
        logger.setLevel(Level.DEBUG);
    }

    @AfterEach
    void tearDown() {
        logger.detachAppender(logs);
        logger.setLevel(originalLevel);
    }

    private static TideDerivation derivation(boolean aboveP95, boolean aboveSpring, boolean widened) {
        return new TideDerivation(TideState.HIGH, HIGH, new BigDecimal("4.80"), LOW, new BigDecimal("1.20"),
                true, widened, HIGH.minusMinutes(5), LOW.plusMinutes(7), LunarTideType.SPRING_TIDE,
                "FULL_MOON", true, aboveP95, aboveSpring, new BigDecimal("4.40"), new BigDecimal("3.60"), 0.5);
    }

    private static TideSnapshot snapshot(BigDecimal highHeight, BigDecimal lowHeight, LocalDateTime highTime) {
        return new TideSnapshot(TideState.HIGH, highTime, highHeight, LOW, lowHeight, true, HIGH, LOW,
                null, null, null, null);
    }

    private static AtmosphericData withTide(BigDecimal highHeight, BigDecimal lowHeight, LocalDateTime highTime) {
        return TestAtmosphericData.builder().locationName("Craster")
                .tide(snapshot(highHeight, lowHeight, highTime)).build();
    }

    private static AtmosphericData coastalBase() {
        return withTide(new BigDecimal("4.80"), new BigDecimal("1.20"), HIGH);
    }

    private static OpenMeteoForecastResponse forecast(List<Double> pressure, List<Double> speed,
            List<Integer> dir) {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(List.of("2026-03-30T18:00", "2026-03-30T19:00", "2026-03-30T20:00"));
        hourly.setPressureMsl(pressure);
        hourly.setWindSpeed10m(speed);
        hourly.setWindDirection10m(dir);
        response.setHourly(hourly);
        return response;
    }

    private static OpenMeteoForecastResponse fullForecast() {
        return forecast(List.of(1013.0, 985.5, 1010.0), List.of(5.0, 14.5, 6.0), List.of(10, 65, 20));
    }

    private static TideStats stats(BigDecimal p95, BigDecimal spring) {
        return new TideStats(BigDecimal.valueOf(4.00), BigDecimal.valueOf(5.20), BigDecimal.valueOf(0.80),
                BigDecimal.valueOf(0.50), 100L, BigDecimal.valueOf(3.20), BigDecimal.valueOf(4.30),
                BigDecimal.valueOf(4.50), p95, 15L, BigDecimal.valueOf(0.15), spring,
                BigDecimal.valueOf(4.70), 5L);
    }

    private static StormSurgeBreakdown breakdown() {
        return new StormSurgeBreakdown(0.23, 0.12, 0.35, 985.5, 14.5, 65.0, 0.85, TideRiskLevel.MODERATE,
                "Test surge");
    }

    private void stubSurge(String lunar, double range, double highTide) {
        when(surgeService.augment(985.5, 14.5, 65.0, COASTAL, lunar, range, highTide))
                .thenReturn(new WeatherAugmentedTideService.AugmentedTideResult(breakdown(), 3.95, 5.15));
    }

    // ------------------------------------------------------------------ snapshot / context / snapshotFor

    @Test
    @DisplayName("snapshot maps every derived field and collapses the statistical flags: above P95 first")
    void snapshotMapsAllFieldsWithP95First() {
        when(tideFactDeriver.derive(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET, extremes))
                .thenReturn(Optional.of(derivation(true, true, true)));

        Optional<TideSnapshot> result = tide.snapshot(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET, extremes);

        assertThat(result).contains(new TideSnapshot(TideState.HIGH, HIGH, new BigDecimal("4.80"), LOW,
                new BigDecimal("1.20"), true, HIGH.minusMinutes(5), LOW.plusMinutes(7),
                LunarTideType.SPRING_TIDE, "FULL_MOON", true, TideStatisticalSize.EXTRA_EXTRA_HIGH));
    }

    @Test
    @DisplayName("snapshot: only above the spring threshold is EXTRA_HIGH, and neither flag is null")
    void snapshotStatisticalSizeSpringAndNone() {
        when(tideFactDeriver.derive(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET, null))
                .thenReturn(Optional.of(derivation(false, true, false)), Optional.of(derivation(false, false, false)));

        assertThat(tide.snapshot(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET, null))
                .get().extracting(TideSnapshot::statisticalSize).isEqualTo(TideStatisticalSize.EXTRA_HIGH);
        assertThat(tide.snapshot(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET, null))
                .get().extracting(TideSnapshot::statisticalSize).isNull();
    }

    @Test
    @DisplayName("snapshot is empty when nothing could be derived")
    void snapshotEmptyWhenNotDerived() {
        when(tideFactDeriver.derive(null, EVENT, Set.of(), 55.5, -1.6, TargetType.SUNRISE, null))
                .thenReturn(Optional.empty());

        assertThat(tide.snapshot(null, EVENT, Set.of(), 55.5, -1.6, TargetType.SUNRISE, null)).isEmpty();
    }

    @Test
    @DisplayName("context carries the widened flag both ways beside the same snapshot mapping")
    void contextCarriesWidenedFlag() {
        when(tideFactDeriver.derive(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET))
                .thenReturn(Optional.of(derivation(false, false, true)), Optional.of(derivation(false, false, false)));

        Optional<TideContext> widened = tide.context(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET);
        Optional<TideContext> tight = tide.context(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET);

        assertThat(widened).get().extracting(TideContext::widenedAligned).isEqualTo(true);
        assertThat(tight).get().extracting(TideContext::widenedAligned).isEqualTo(false);
        assertThat(widened.get().snapshot().nextHighTideHeightMetres()).isEqualTo(new BigDecimal("4.80"));
        assertThat(widened.get().snapshot().statisticalSize()).isNull();
    }

    @Test
    @DisplayName("context is empty when nothing could be derived")
    void contextEmptyWhenNotDerived() {
        when(tideFactDeriver.derive(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET)).thenReturn(Optional.empty());

        assertThat(tide.context(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET)).isEmpty();
    }

    @Test
    @DisplayName("snapshotFor passes only the distinct, non-null ids of locations that have tide types")
    void snapshotForFiltersToDistinctCoastalIds() {
        List<LocationEntity> locations = new ArrayList<>();
        locations.add(coastal(1L, Set.of(TideType.HIGH)));
        locations.add(coastal(1L, Set.of(TideType.LOW)));
        locations.add(coastal(null, Set.of(TideType.HIGH)));
        locations.add(coastal(3L, null));
        locations.add(coastal(4L, Set.of()));
        locations.add(coastal(2L, Set.of(TideType.HIGH)));
        List<LocalDate> dates = List.of(LocalDate.of(2026, 3, 30), LocalDate.of(2026, 3, 29));
        when(tideService.snapshotFor(List.of(1L, 2L), dates)).thenReturn(extremes);

        assertThat(tide.snapshotFor(locations, dates)).isSameAs(extremes);
    }

    @Test
    @DisplayName("snapshotFor with no coastal location asks for an empty id list")
    void snapshotForNoCoastalLocations() {
        List<LocalDate> dates = List.of(LocalDate.of(2026, 3, 30));
        when(tideService.snapshotFor(List.of(), dates)).thenReturn(extremes);

        assertThat(tide.snapshotFor(List.of(coastal(9L, Set.of())), dates)).isSameAs(extremes);
    }

    private static LocationEntity coastal(Long id, Set<TideType> types) {
        return LocationEntity.builder().id(id).name("L" + id).tideType(types).build();
    }

    // ------------------------------------------------------------------ withStormSurge guards

    @Test
    @DisplayName("a non-tidal location is returned untouched and nothing is called")
    void nonTidalIsUntouched() {
        AtmosphericData base = coastalBase();

        assertThat(tide.withStormSurge(base, CoastalParameters.NON_TIDAL, 1L, "Craster", fullForecast()))
                .isSameAs(base);
        verifyNoInteractions(tideService, surgeService, calibrationLogger);
    }

    @Test
    @DisplayName("no tide snapshot, no next high time, no next high height or no forecast: untouched")
    void missingTideOrForecastIsUntouched() {
        AtmosphericData noTide = TestAtmosphericData.defaults();
        AtmosphericData noTime = withTide(new BigDecimal("4.80"), new BigDecimal("1.20"), null);
        AtmosphericData noHeight = withTide(null, new BigDecimal("1.20"), HIGH);
        AtmosphericData base = coastalBase();

        assertThat(tide.withStormSurge(noTide, COASTAL, 1L, "Craster", fullForecast())).isSameAs(noTide);
        assertThat(tide.withStormSurge(noTime, COASTAL, 1L, "Craster", fullForecast())).isSameAs(noTime);
        assertThat(tide.withStormSurge(noHeight, COASTAL, 1L, "Craster", fullForecast())).isSameAs(noHeight);
        assertThat(tide.withStormSurge(base, COASTAL, 1L, "Craster", null)).isSameAs(base);
        verifyNoInteractions(tideService, surgeService, calibrationLogger);
    }

    @Test
    @DisplayName("a missing pressure, wind speed or wind direction value skips the surge with a debug line")
    void missingWeatherValueSkipsSurge() {
        AtmosphericData base = coastalBase();
        List<Double> nullMiddle = new ArrayList<>(List.of(1013.0, 985.5, 1010.0));
        nullMiddle.set(1, null);
        List<Integer> nullDir = new ArrayList<>(List.of(10, 65, 20));
        nullDir.set(1, null);

        assertThat(tide.withStormSurge(base, COASTAL, 1L, "Craster",
                forecast(nullMiddle, List.of(5.0, 14.5, 6.0), List.of(10, 65, 20)))).isSameAs(base);
        assertThat(tide.withStormSurge(base, COASTAL, 1L, "Craster",
                forecast(List.of(1013.0, 985.5, 1010.0), nullMiddle, List.of(10, 65, 20)))).isSameAs(base);
        assertThat(tide.withStormSurge(base, COASTAL, 1L, "Craster",
                forecast(List.of(1013.0, 985.5, 1010.0), List.of(5.0, 14.5, 6.0), nullDir))).isSameAs(base);

        assertThat(logs.list).filteredOn(e -> e.getLevel() == Level.DEBUG).hasSize(3)
                .allSatisfy(e -> assertThat(e.getFormattedMessage())
                        .isEqualTo("Surge skipped for Craster: missing weather at high-tide time "
                                + "2026-03-30T19:15"));
        verifyNoInteractions(tideService, surgeService, calibrationLogger);
    }

    @Test
    @DisplayName("an absent list, or one shorter than the nearest slot, skips the surge")
    void absentOrShortListSkipsSurge() {
        AtmosphericData base = coastalBase();

        assertThat(tide.withStormSurge(base, COASTAL, 1L, "Craster",
                forecast(null, List.of(5.0, 14.5, 6.0), List.of(10, 65, 20)))).isSameAs(base);
        assertThat(tide.withStormSurge(base, COASTAL, 1L, "Craster",
                forecast(List.of(1013.0, 985.5, 1010.0), List.of(5.0), List.of(10, 65, 20)))).isSameAs(base);
        assertThat(tide.withStormSurge(base, COASTAL, 1L, "Craster",
                forecast(List.of(1013.0, 985.5, 1010.0), List.of(5.0, 14.5, 6.0), null))).isSameAs(base);
        verifyNoInteractions(tideService, surgeService, calibrationLogger);
    }

    @Test
    @DisplayName("a forecast with no hourly block fails inside the try: warns with the NPE text and returns base")
    void nullHourlyWarnsAndReturnsBase() {
        AtmosphericData base = coastalBase();

        assertThat(tide.withStormSurge(base, COASTAL, 1L, "Craster", new OpenMeteoForecastResponse()))
                .isSameAs(base);

        assertThat(logs.list).filteredOn(e -> e.getLevel() == Level.WARN).singleElement()
                .satisfies(e -> assertThat(e.getFormattedMessage()).startsWith(
                        "Surge calculation failed for Craster — continuing without surge: "
                        + "Cannot invoke \"com.gregochr.goldenhour.model.OpenMeteoForecastResponse$Hourly"
                        + ".getTime()\" because \"h\" is null"));
    }

    // ------------------------------------------------------------------ withStormSurge happy paths

    @Test
    @DisplayName("surge reads the slot nearest the high tide and passes the exact figures to the surge service")
    void surgeUsesTheHighTideSlot() {
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());
        stubSurge("REGULAR_TIDE", 4.8 - 1.2, 4.8);

        AtmosphericData result = tide.withStormSurge(coastalBase(), COASTAL, 1L, "Craster", fullForecast());

        assertThat(result.surge()).isEqualTo(breakdown());
        assertThat(result.adjustedRangeMetres()).isEqualTo(3.95);
        assertThat(result.astronomicalRangeMetres()).isEqualTo(4.8 - 1.2);
        verify(calibrationLogger).logPrediction(1L, "Craster", Instant.parse("2026-03-30T19:15:00Z"),
                breakdown());
    }

    @Test
    @DisplayName("a missing next low height counts as zero in the astronomical range")
    void missingLowHeightCountsAsZero() {
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());
        stubSurge("REGULAR_TIDE", 4.8, 4.8);

        AtmosphericData result = tide.withStormSurge(withTide(new BigDecimal("4.80"), null, HIGH), COASTAL, 1L,
                "Craster", fullForecast());

        assertThat(result.astronomicalRangeMetres()).isEqualTo(4.8);
    }

    @Test
    @DisplayName("above P95 is a KING_TIDE")
    void aboveP95IsKing() {
        when(tideService.getTideStats(1L))
                .thenReturn(Optional.of(stats(new BigDecimal("4.70"), new BigDecimal("4.40"))));
        stubSurge("KING_TIDE", 4.8 - 1.2, 4.8);

        assertThat(tide.withStormSurge(coastalBase(), COASTAL, 1L, "Craster", fullForecast()).surge())
                .isEqualTo(breakdown());
    }

    @Test
    @DisplayName("not above P95 but above the spring threshold is a SPRING_TIDE")
    void aboveSpringOnlyIsSpring() {
        when(tideService.getTideStats(1L))
                .thenReturn(Optional.of(stats(new BigDecimal("4.90"), new BigDecimal("4.40"))));
        stubSurge("SPRING_TIDE", 4.8 - 1.2, 4.8);

        assertThat(tide.withStormSurge(coastalBase(), COASTAL, 1L, "Craster", fullForecast()).surge())
                .isEqualTo(breakdown());
    }

    @Test
    @DisplayName("a null P95 falls through to the spring threshold")
    void nullP95FallsThroughToSpring() {
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats(null, new BigDecimal("4.40"))));
        stubSurge("SPRING_TIDE", 4.8 - 1.2, 4.8);

        assertThat(tide.withStormSurge(coastalBase(), COASTAL, 1L, "Craster", fullForecast()).surge())
                .isEqualTo(breakdown());
    }

    @Test
    @DisplayName("null P95 and null spring threshold is a REGULAR_TIDE")
    void nullThresholdsAreRegular() {
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats(null, null)));
        stubSurge("REGULAR_TIDE", 4.8 - 1.2, 4.8);

        assertThat(tide.withStormSurge(coastalBase(), COASTAL, 1L, "Craster", fullForecast()).surge())
                .isEqualTo(breakdown());
    }

    @Test
    @DisplayName("a height equal to P95 or to the spring threshold is not above it: REGULAR_TIDE")
    void heightEqualToThresholdsIsRegular() {
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats(new BigDecimal("4.80"),
                new BigDecimal("4.80"))));
        stubSurge("REGULAR_TIDE", 4.8 - 1.2, 4.8);

        assertThat(tide.withStormSurge(coastalBase(), COASTAL, 1L, "Craster", fullForecast()).surge())
                .isEqualTo(breakdown());
    }

    @Test
    @DisplayName("a failure in the surge service is logged as a warning and the data is returned unchanged")
    void surgeFailureReturnsBase() {
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());
        when(surgeService.augment(985.5, 14.5, 65.0, COASTAL, "REGULAR_TIDE", 4.8 - 1.2, 4.8))
                .thenThrow(new IllegalStateException("boom"));
        AtmosphericData base = coastalBase();

        assertThat(tide.withStormSurge(base, COASTAL, 1L, "Craster", fullForecast())).isSameAs(base);

        assertThat(logs.list).filteredOn(e -> e.getLevel() == Level.WARN).singleElement()
                .satisfies(e -> assertThat(e.getFormattedMessage())
                        .isEqualTo("Surge calculation failed for Craster — continuing without surge: boom"));
        verifyNoInteractions(calibrationLogger);
    }

    @Test
    @DisplayName("context carries tideGood from the derivation, apart from alignment")
    void contextCarriesTideGood() {
        when(tideFactDeriver.derive(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET)).thenReturn(Optional.of(
                new TideDerivation(TideState.MID, null, null, null, null, false, false, null, null,
                        LunarTideType.REGULAR_TIDE, "NEW_MOON", null, false, false, null, null, null, null,
                        true, 12.0)));

        TideContext context = tide.context(7L, EVENT, TYPES, 55.5, -1.6, TargetType.SUNSET).orElseThrow();

        assertThat(context.tideGood()).isTrue();
        assertThat(context.snapshot().tideAligned()).isFalse();
    }
}
