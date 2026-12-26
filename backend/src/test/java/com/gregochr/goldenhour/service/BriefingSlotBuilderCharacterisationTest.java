package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.TideDerivation;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Whole-slot and call-order behaviour of {@link BriefingSlotBuilder}: every field of a built slot,
 * what each input missing does, and which collaborators are read at all.
 */
@ExtendWith(MockitoExtension.class)
class BriefingSlotBuilderCharacterisationTest {

    private static final LocalDate DAY = LocalDate.of(2026, 3, 25);
    private static final List<String> FLAGS = List.of("a flag");

    @Mock
    private SolarService solarService;
    @Mock
    private LocationService locationService;
    @Mock
    private TideFactDeriver tideFactDeriver;
    @Mock
    private BriefingVerdictEvaluator verdictEvaluator;
    @Mock
    private WoodlandVerdictEvaluator woodlandEvaluator;
    @Mock
    private TideExtremeRepository tideExtremeRepository;
    @Mock
    private EclipseSightAssembler eclipseSightAssembler;

    private BriefingSlotBuilder builder() {
        return new BriefingSlotBuilder(solarService, locationService, tideFactDeriver, verdictEvaluator,
                woodlandEvaluator, tideExtremeRepository, eclipseSightAssembler);
    }

    private static LocationEntity location(Long id, LocationType type, Set<TideType> tides) {
        return LocationEntity.builder()
                .id(id).name("Place").lat(55.6).lon(-1.7)
                .locationType(Set.of(type))
                .tideType(tides).solarEventType(Set.of())
                .enabled(true).createdAt(LocalDateTime.of(2026, 1, 1, 0, 0)).build();
    }

    /** A day of hours where every value is distinct to its index, so a wrong index is visible. */
    private static OpenMeteoForecastResponse forecast(boolean withOptionalLists) {
        OpenMeteoForecastResponse.Hourly h = new OpenMeteoForecastResponse.Hourly();
        List<String> times = new ArrayList<>();
        List<Integer> low = new ArrayList<>();
        List<Integer> mid = new ArrayList<>();
        List<Integer> high = new ArrayList<>();
        List<Double> precip = new ArrayList<>();
        List<Double> visibility = new ArrayList<>();
        List<Integer> humidity = new ArrayList<>();
        List<Double> wind = new ArrayList<>();
        List<Double> temp = new ArrayList<>();
        List<Double> apparent = new ArrayList<>();
        List<Integer> code = new ArrayList<>();
        List<Integer> direction = new ArrayList<>();
        List<Integer> chance = new ArrayList<>();
        for (int i = 0; i < 24; i++) {
            times.add(DAY.atStartOfDay().plusHours(i).toString());
            low.add(i);
            mid.add(30 + i);
            high.add(60 + i);
            precip.add(i + 0.125);
            visibility.add(1000 * i + 0.9);
            humidity.add(50 + i);
            wind.add(i + 0.135);
            temp.add(i + 0.5);
            apparent.add(i - 0.5);
            code.add(100 + i);
            direction.add(200 + i);
            chance.add(70 + i);
        }
        h.setTime(times);
        h.setCloudCoverLow(low);
        h.setPrecipitation(precip);
        h.setVisibility(visibility);
        h.setRelativeHumidity2m(humidity);
        h.setWindSpeed10m(wind);
        if (withOptionalLists) {
            h.setCloudCoverMid(mid);
            h.setCloudCoverHigh(high);
            h.setTemperature2m(temp);
            h.setApparentTemperature(apparent);
            h.setWeatherCode(code);
            h.setWindDirection10m(direction);
            h.setPrecipitationProbability(chance);
        }
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(h);
        return response;
    }

    private static int hourOf(TargetType event) {
        return event == TargetType.SUNRISE ? 6 : 18;
    }

    private LocalDateTime stubSolar(LocationEntity loc, TargetType event) {
        LocalDateTime at = DAY.atTime(hourOf(event), 0);
        if (event == TargetType.SUNRISE) {
            when(solarService.sunriseUtc(loc.getLat(), loc.getLon(), DAY)).thenReturn(at);
        } else {
            when(solarService.sunsetUtc(loc.getLat(), loc.getLon(), DAY)).thenReturn(at);
        }
        return at;
    }

    private static BriefingSlot.WeatherConditions weather(int i, boolean optional, Integer[] horizon) {
        return new BriefingSlot.WeatherConditions(i,
                BigDecimal.valueOf(i + 0.125).setScale(2, java.math.RoundingMode.HALF_UP),
                1000 * i, 50 + i, optional ? i + 0.5 : null, optional ? i - 0.5 : null,
                optional ? 100 + i : null,
                BigDecimal.valueOf(i + 0.135).setScale(2, java.math.RoundingMode.HALF_UP),
                optional ? 30 + i : 0, optional ? 60 + i : 0,
                horizon[0], horizon[1], horizon[2], horizon[3], horizon[4],
                optional ? 200 + i : null, optional ? 70 + i : null);
    }

    private static BriefingVerdictEvaluator.WeatherMetrics metrics(BriefingSlot.WeatherConditions w,
            boolean building) {
        return new BriefingVerdictEvaluator.WeatherMetrics(w.lowCloudPercent(), w.precipitationMm(),
                w.visibilityMetres(), w.humidityPercent(), w.midCloudPercent(), w.highCloudPercent(), building,
                w.sunSideLowCloudPercent(), w.sunSideMidCloudPercent(), w.sunSideHighCloudPercent());
    }

    /** Stubs the verdict chain to GO throughout; the trend low cloud is idx-2..idx. */
    private void stubChain(BriefingSlot.WeatherConditions w, int i, boolean hasSunLow,
            BriefingVerdictEvaluator.TideContext context) {
        when(verdictEvaluator.determineVerdict(w.lowCloudPercent(), w.precipitationMm(),
                w.visibilityMetres(), w.humidityPercent())).thenReturn(Verdict.GO);
        when(verdictEvaluator.applyMidCloudDemotion(Verdict.GO, w.midCloudPercent())).thenReturn(Verdict.GO);
        when(verdictEvaluator.applyCloudTrendDemotion(Verdict.GO, List.of(i - 2, i - 1, i)))
                .thenReturn(Verdict.GO);
        when(verdictEvaluator.applyClearSkyDemotion(Verdict.GO, metrics(w, false))).thenReturn(Verdict.GO);
        if (hasSunLow) {
            when(verdictEvaluator.applyHorizonCloudDemotion(Verdict.GO, w.sunSideLowCloudPercent()))
                    .thenReturn(Verdict.GO);
        }
        when(verdictEvaluator.buildFlags(metrics(w, false), context, false)).thenReturn(FLAGS);
    }

    private static final BriefingVerdictEvaluator.TideContext NO_TIDE =
            new BriefingVerdictEvaluator.TideContext(null, false, false, false, null, false);

    private static BriefingSlot expectedSlot(LocalDateTime at, BriefingSlot.WeatherConditions w,
            BriefingSlot.TideInfo tide) {
        return new BriefingSlot(7L, "Place", at, Verdict.GO, w, tide, FLAGS);
    }

    @ParameterizedTest
    @EnumSource(value = TargetType.class, names = {"SUNRISE", "SUNSET"})
    @DisplayName("inland: every field, no optional list, no horizon, the calls in order")
    void inlandEveryInputMissing(TargetType event) {
        LocationEntity loc = location(7L, LocationType.LANDSCAPE, Set.of());
        LocalDateTime at = stubSolar(loc, event);
        int i = hourOf(event);
        BriefingSlot.WeatherConditions w = weather(i, false, new Integer[5]);
        stubChain(w, i, false, NO_TIDE);
        when(locationService.isCoastal(loc)).thenReturn(false);

        BriefingSlot slot = builder().buildSlot(
                new BriefingSlotBuilder.LocationWeather(loc, forecast(false)), DAY, event);

        assertThat(slot).isEqualTo(expectedSlot(at, w, BriefingSlot.TideInfo.NONE));
        InOrder order = inOrder(solarService, locationService, verdictEvaluator, eclipseSightAssembler);
        if (event == TargetType.SUNRISE) {
            order.verify(solarService).sunriseUtc(55.6, -1.7, DAY);
        } else {
            order.verify(solarService).sunsetUtc(55.6, -1.7, DAY);
        }
        order.verify(locationService).isCoastal(loc);
        order.verify(verdictEvaluator).determineVerdict(w.lowCloudPercent(), w.precipitationMm(),
                w.visibilityMetres(), w.humidityPercent());
        order.verify(verdictEvaluator).applyMidCloudDemotion(Verdict.GO, 0);
        order.verify(verdictEvaluator).applyCloudTrendDemotion(Verdict.GO, List.of(i - 2, i - 1, i));
        order.verify(verdictEvaluator).applyClearSkyDemotion(Verdict.GO, metrics(w, false));
        order.verify(locationService).isCoastal(loc);
        order.verify(verdictEvaluator).buildFlags(metrics(w, false), NO_TIDE, false);
        order.verify(eclipseSightAssembler).forSlot(loc, DAY, event);
        verifyNoMoreInteractions(solarService, locationService, verdictEvaluator, eclipseSightAssembler);
        verifyNoInteractions(tideFactDeriver, tideExtremeRepository, woodlandEvaluator);
    }

    @ParameterizedTest
    @EnumSource(value = TargetType.class, names = {"SUNRISE", "SUNSET"})
    @DisplayName("coastal: every field with all inputs, horizons and an eclipse sight")
    void coastalAllInputs(TargetType event) {
        LocationEntity loc = location(7L, LocationType.SEASCAPE, Set.of(TideType.HIGH));
        LocalDateTime at = stubSolar(loc, event);
        int i = hourOf(event);
        Integer[] horizon = {i, 30 + i, 60 + i, 30 + i, 60 + i};
        BriefingSlot.WeatherConditions w = weather(i, true, horizon);
        TideDerivation derivation = new TideDerivation(TideState.MID, null, null, null, null, true, false,
                null, null, LunarTideType.REGULAR_TIDE, "NEW_MOON", true, false, false, null, null, 0.5,
                40, true, 10.0);
        stubChain(w, i, true, new BriefingVerdictEvaluator.TideContext("MID", true, false, false,
                LunarTideType.REGULAR_TIDE, false));
        when(locationService.isCoastal(loc)).thenReturn(true);
        when(tideFactDeriver.derive(7L, at, Set.of(TideType.HIGH), 55.6, -1.7, event, null))
                .thenReturn(Optional.of(derivation));
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                7L, at.minusDays(2), at.plusDays(2))).thenReturn(List.<TideExtremeEntity>of());
        BriefingSlot.EclipseSight sight = new BriefingSlot.EclipseSight("partial", 1, 2, "N", at, at, at,
                at, at, false, false, "race", List.of());
        when(eclipseSightAssembler.forSlot(loc, DAY, event)).thenReturn(sight);

        BriefingSlot slot = builder().buildSlot(new BriefingSlotBuilder.LocationWeather(loc, forecast(true)),
                DAY, event, forecast(true), forecast(true), null);

        BriefingSlot.TideInfo tide = new BriefingSlot.TideInfo("MID", true, null, null, false, false,
                LunarTideType.REGULAR_TIDE, "NEW_MOON", true, null, null, null, null, null, null, null,
                null, null, 0.5, 40, true);
        assertThat(slot).isEqualTo(expectedSlot(at, w, tide).withEclipse(sight));
    }

    @ParameterizedTest
    @EnumSource(value = TargetType.class, names = {"SUNRISE", "SUNSET"})
    @DisplayName("coastal with no derivable tide: NONE tide, nothing read from the repository")
    void coastalWithoutTide(TargetType event) {
        LocationEntity loc = location(7L, LocationType.SEASCAPE, Set.of(TideType.HIGH));
        LocalDateTime at = stubSolar(loc, event);
        int i = hourOf(event);
        BriefingSlot.WeatherConditions w = weather(i, true, new Integer[] {null, null, null, 30 + i, 60 + i});
        stubChain(w, i, false, NO_TIDE);
        when(locationService.isCoastal(loc)).thenReturn(true);
        when(tideFactDeriver.derive(7L, at, Set.of(TideType.HIGH), 55.6, -1.7, event, null))
                .thenReturn(Optional.empty());

        BriefingSlot slot = builder().buildSlot(new BriefingSlotBuilder.LocationWeather(loc, forecast(true)),
                DAY, event, null, forecast(true), null);

        assertThat(slot).isEqualTo(expectedSlot(at, w, BriefingSlot.TideInfo.NONE));
        verifyNoInteractions(tideExtremeRepository, woodlandEvaluator);
    }

    @ParameterizedTest
    @EnumSource(value = TargetType.class, names = {"SUNRISE", "SUNSET"})
    @DisplayName("a wood reads no tide, coastal check, eclipse or horizon forecast")
    void woodlandReadsNothingItDoesNotNeed(TargetType event) {
        LocationEntity loc = location(7L, LocationType.WOODLAND, Set.of(TideType.HIGH));
        LocalDateTime at = stubSolar(loc, event);
        int i = hourOf(event);
        WoodlandVerdictEvaluator.WoodlandMetrics woodMetrics = new WoodlandVerdictEvaluator.WoodlandMetrics(
                i, 30 + i, 1000 * i,
                BigDecimal.valueOf(i + 0.125).setScale(2, java.math.RoundingMode.HALF_UP),
                BigDecimal.valueOf(i + 0.135).setScale(2, java.math.RoundingMode.HALF_UP));
        when(woodlandEvaluator.determineVerdict(woodMetrics)).thenReturn(Verdict.GO);
        when(woodlandEvaluator.buildFlags(woodMetrics)).thenReturn(FLAGS);
        OpenMeteoForecastResponse sun = mock(OpenMeteoForecastResponse.class);
        OpenMeteoForecastResponse anti = mock(OpenMeteoForecastResponse.class);

        BriefingSlot slot = builder().buildSlot(new BriefingSlotBuilder.LocationWeather(loc, forecast(true)),
                DAY, event, sun, anti, null);

        assertThat(slot).isEqualTo(BriefingSlot.canopySlot(7L, "Place", at, Verdict.GO,
                weather(i, true, new Integer[5]), FLAGS));
        verifyNoInteractions(sun, anti, locationService, tideFactDeriver, tideExtremeRepository,
                eclipseSightAssembler, verdictEvaluator);
    }

    @Test
    @DisplayName("an unsolvable solar time: null, one DEBUG line on the builder's logger, nothing else read")
    void solarFailure() {
        LocationEntity loc = location(7L, LocationType.LANDSCAPE, Set.of());
        when(solarService.sunsetUtc(55.6, -1.7, DAY)).thenThrow(new IllegalStateException("boom"));
        OpenMeteoForecastResponse response = mock(OpenMeteoForecastResponse.class);
        Logger logger = (Logger) LoggerFactory.getLogger(BriefingSlotBuilder.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        Level before = logger.getLevel();
        logger.setLevel(Level.DEBUG);
        logger.addAppender(appender);
        try {
            assertThat(builder().buildSlot(new BriefingSlotBuilder.LocationWeather(loc, response), DAY,
                    TargetType.SUNSET)).isNull();
        } finally {
            logger.detachAppender(appender);
            logger.setLevel(before);
        }

        assertThat(appender.list).singleElement().satisfies(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.DEBUG);
            assertThat(event.getFormattedMessage())
                    .isEqualTo("Cannot compute SUNSET for Place on 2026-03-25: boom");
        });
        verifyNoInteractions(response, locationService, tideFactDeriver, tideExtremeRepository,
                eclipseSightAssembler, verdictEvaluator, woodlandEvaluator);
    }

    @Test
    @DisplayName("no forecast throws after the solar time and before any other collaborator")
    void noForecast() {
        LocationEntity loc = location(7L, LocationType.LANDSCAPE, Set.of());
        stubSolar(loc, TargetType.SUNSET);

        assertThatThrownBy(() -> builder().buildSlot(new BriefingSlotBuilder.LocationWeather(loc, null), DAY,
                TargetType.SUNSET)).isInstanceOf(NullPointerException.class);
        verifyNoInteractions(locationService, tideFactDeriver, eclipseSightAssembler, verdictEvaluator);
    }

    @Test
    @DisplayName("the snapshot: no dates reads neither the locations, the coastal test nor the repository")
    void snapshotWithoutDates() {
        Collection<LocationEntity> locations = mock();

        TideExtremeSnapshot snapshot = builder().snapshotFor(locations, List.of());

        assertThat(snapshot.rowCount()).isZero();
        verifyNoInteractions(locations, locationService, tideExtremeRepository);
    }

    @Test
    @DisplayName("the snapshot: coastal ids with no nulls, loaded once over the dates' window")
    void snapshotLoadsCoastalIds() {
        LocationEntity coastal = location(1L, LocationType.SEASCAPE, Set.of(TideType.HIGH));
        LocationEntity inland = location(2L, LocationType.LANDSCAPE, Set.of());
        LocationEntity unsaved = location(null, LocationType.SEASCAPE, Set.of(TideType.LOW));
        when(locationService.isCoastal(coastal)).thenReturn(true);
        when(locationService.isCoastal(inland)).thenReturn(false);
        when(locationService.isCoastal(unsaved)).thenReturn(true);
        LocalDateTime from = LocalDateTime.of(2026, 3, 22, 0, 0);
        LocalDateTime to = LocalDateTime.of(2026, 3, 30, 23, 0);
        TideExtremeEntity row = new TideExtremeEntity();
        row.setLocationId(1L);
        row.setEventTime(from);
        when(tideExtremeRepository.findByLocationIdInAndEventTimeBetweenOrderByEventTimeAsc(
                Set.of(1L), from, to)).thenReturn(List.of(row));

        TideExtremeSnapshot snapshot = builder().snapshotFor(List.of(coastal, inland, unsaved),
                List.of(DAY, DAY.plusDays(1), DAY.plusDays(2)));

        assertThat(snapshot.rowCount()).isEqualTo(1);
        assertThat(snapshot.between(tideExtremeRepository, 1L, from, to)).containsExactly(row);
        InOrder order = inOrder(locationService, tideExtremeRepository);
        order.verify(locationService).isCoastal(coastal);
        order.verify(locationService).isCoastal(inland);
        order.verify(locationService).isCoastal(unsaved);
        order.verify(tideExtremeRepository).findByLocationIdInAndEventTimeBetweenOrderByEventTimeAsc(
                Set.of(1L), from, to);
        verifyNoMoreInteractions(locationService, tideExtremeRepository);
    }

    @Test
    @DisplayName("the snapshot: no coastal location means no query")
    void snapshotWithoutCoastalLocations() {
        LocationEntity inland = location(2L, LocationType.LANDSCAPE, Set.of());
        when(locationService.isCoastal(inland)).thenReturn(false);

        assertThat(builder().snapshotFor(List.of(inland), List.of(DAY)).rowCount()).isZero();
        verifyNoInteractions(tideExtremeRepository);
    }
}
