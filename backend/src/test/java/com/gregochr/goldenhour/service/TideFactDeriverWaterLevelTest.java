package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.TideData;
import com.gregochr.goldenhour.model.TideDerivation;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.OptionalDouble;
import java.util.Set;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.doubleThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/** Tests the water-level rank and {@code tideGood} on {@link TideFactDeriver}. */
@ExtendWith(MockitoExtension.class)
class TideFactDeriverWaterLevelTest {

    private static final Long LOC = 7L;
    private static final LocalDateTime EVENT = LocalDateTime.of(2031, 6, 21, 20, 47);
    private static final double LAT = 55.0;
    private static final double LON = -1.6;
    private static final double LEVEL = 4.2;

    @Mock
    private TideService tideService;
    @Mock
    private LunarPhaseService lunarPhaseService;
    @Mock
    private SolarService solarService;
    @Mock
    private TideLevelIndex tideLevelIndex;

    private void stubSolar(SolarService solar) {
        when(solar.goldenBlueWindow(LAT, LON, EVENT.toLocalDate(), false)).thenReturn(
                new SolarService.SolarWindow(EVENT.minusMinutes(30), EVENT, EVENT.minusMinutes(30), EVENT));
    }

    private TideDerivation derive(Set<TideType> wants, boolean aligned, Double level) {
        stubSolar(solarService);
        TideData tide = new TideData(TideState.MID, false, null, null, null, null, null, null);
        when(tideService.deriveDualWindowTideData(LOC, EVENT, 15L, 75L))
                .thenReturn(Optional.of(new TideService.DualWindowTideData(tide, tide, null, level)));
        when(tideService.calculateTideAligned(tide, wants)).thenReturn(aligned);
        when(lunarPhaseService.classifyTide(EVENT.toLocalDate())).thenReturn(LunarTideType.REGULAR_TIDE);
        return new TideFactDeriver(tideService, lunarPhaseService, solarService, tideLevelIndex)
                .derive(LOC, EVENT, wants, LAT, LON, TargetType.SUNSET).orElseThrow();
    }

    private static Set<TideType> wants(String names) {
        return Arrays.stream(names.split("\\+")).map(TideType::valueOf).collect(Collectors.toSet());
    }

    @ParameterizedTest
    @CsvSource({"HIGH,true", "LOW,false", "HIGH+MID,true", "LOW+MID,false"})
    @DisplayName("exactly one of high or low wanted: ranked in that direction, good at 25")
    void rankedWants(String names, boolean atOrAbove) {
        when(tideLevelIndex.rank(LOC, LAT, LON, LEVEL, atOrAbove)).thenReturn(OptionalDouble.of(25.0));

        TideDerivation d = derive(wants(names), false, LEVEL);

        assertThat(d.waterLevelRank()).isEqualTo(25.0);
        assertThat(d.tideGood()).isTrue();
        assertThat(d.tideAligned()).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"MID", "HIGH+LOW", "HIGH+MID+LOW"})
    @DisplayName("mid only, high and low, and all three are never ranked")
    void unrankedWants(String names) {
        TideDerivation d = derive(wants(names), false, LEVEL);

        assertThat(d.waterLevelRank()).isNull();
        assertThat(d.tideGood()).isFalse();
        verifyNoInteractions(tideLevelIndex);
    }

    @Test
    @DisplayName("an unranked want set that is aligned is good")
    void unrankedAligned() {
        TideDerivation d = derive(Set.of(TideType.MID), true, LEVEL);
        assertThat(d.tideGood()).isTrue();
        assertThat(d.waterLevelRank()).isNull();
    }

    @Test
    @DisplayName("a rank just over 25 is not good, and leaves the lunar and size facts alone")
    void justOverTheLine() {
        when(tideLevelIndex.rank(LOC, LAT, LON, LEVEL, true)).thenReturn(OptionalDouble.of(25.01));

        TideDerivation d = derive(Set.of(TideType.HIGH), false, LEVEL);

        assertThat(d.tideGood()).isFalse();
        assertThat(d.waterLevelRank()).isEqualTo(25.01);
        assertThat(d.lunarTideType()).isEqualTo(LunarTideType.REGULAR_TIDE);
        assertThat(d.heightAboveP95()).isFalse();
        assertThat(d.heightAboveSpringThreshold()).isFalse();
    }

    @Test
    @DisplayName("an aligned tide stays good however poor its rank")
    void alignedWithPoorRank() {
        when(tideLevelIndex.rank(LOC, LAT, LON, LEVEL, true)).thenReturn(OptionalDouble.of(99.0));

        TideDerivation d = derive(Set.of(TideType.HIGH), true, LEVEL);

        assertThat(d.tideGood()).isTrue();
        assertThat(d.waterLevelRank()).isEqualTo(99.0);
    }

    @Test
    @DisplayName("no level means no rank is asked for and timing decides")
    void noLevel() {
        TideDerivation d = derive(Set.of(TideType.HIGH), false, null);
        assertThat(d.waterLevelRank()).isNull();
        assertThat(d.tideGood()).isFalse();
        verifyNoInteractions(tideLevelIndex);
    }

    @Test
    @DisplayName("too little history means timing decides")
    void noRank() {
        when(tideLevelIndex.rank(LOC, LAT, LON, LEVEL, true)).thenReturn(OptionalDouble.empty());
        TideDerivation d = derive(Set.of(TideType.HIGH), false, LEVEL);
        assertThat(d.waterLevelRank()).isNull();
        assertThat(d.tideGood()).isFalse();
    }

    @Test
    @DisplayName("a failing rank falls back to timing")
    void rankFails() {
        when(tideLevelIndex.rank(LOC, LAT, LON, LEVEL, true))
                .thenThrow(new IllegalStateException("database away"));
        TideDerivation d = derive(Set.of(TideType.HIGH), true, LEVEL);
        assertThat(d.waterLevelRank()).isNull();
        assertThat(d.tideGood()).isTrue();
    }

    @Test
    @DisplayName("on the snapshot path the level comes from the snapshot's rows, with no slot query")
    void snapshotPathIssuesNoExtraQuery() {
        TideExtremeRepository repository = mock(TideExtremeRepository.class);
        TideService real = new TideService(mock(RestClient.class), repository,
                mock(TideFetchRepository.class),
                mock(TideFetchRecorder.class),
                mock(WorldTidesProperties.class),
                mock(JobRunService.class));
        LocalDateTime from = LocalDateTime.of(2031, 6, 17, 23, 0);
        LocalDateTime to = LocalDateTime.of(2031, 6, 24, 23, 0);
        List<TideExtremeEntity> rows = List.of(
                extreme(EVENT.minusHours(3), TideExtremeType.HIGH, "5.0"),
                extreme(EVENT.plusHours(3), TideExtremeType.LOW, "1.0"));
        when(repository.findByLocationIdInAndEventTimeBetweenOrderByEventTimeAsc(Set.of(LOC), from, to))
                .thenReturn(rows);
        TideExtremeSnapshot snapshot = real.snapshotFor(List.of(LOC), List.of(EVENT.toLocalDate()));
        stubSolar(solarService);
        when(tideLevelIndex.rank(eq(LOC), eq(LAT),
                eq(LON),
                doubleThat(l -> Math.abs(l - 3.0) < 1e-9),
                eq(true))).thenReturn(OptionalDouble.of(10.0));

        TideDerivation d = new TideFactDeriver(real, lunarPhaseService, solarService, tideLevelIndex)
                .derive(LOC, EVENT, Set.of(TideType.HIGH), LAT, LON, TargetType.SUNSET, snapshot)
                .orElseThrow();

        assertThat(d.waterLevelRank()).isCloseTo(10.0, within(1e-9));
        assertThat(d.tideGood()).isTrue();
        verify(repository).findByLocationIdInAndEventTimeBetweenOrderByEventTimeAsc(Set.of(LOC), from, to);
        // No next high water, so no statistics are read: the batch load is the only extremes query.
        verifyNoMoreInteractions(repository);
    }

    private static TideExtremeEntity extreme(LocalDateTime at, TideExtremeType type, String height) {
        TideExtremeEntity e = new TideExtremeEntity();
        e.setLocationId(LOC);
        e.setEventTime(at);
        e.setType(type);
        e.setHeightMetres(new BigDecimal(height));
        return e;
    }

    @ParameterizedTest(name = "timing {0}, rank {1}, good {2} gives {3}")
    @CsvSource({
        "40,  0.0,   true,  100",
        "40,  25.0,  true,  75",
        "40,  25.01, false, 74",
        "90,  100.0, false, 0",
        "0,   0.0,   false, 74",
        "88,  99.0,  true,  88",
        "  ,  25.0,  true,  75",
        "  ,  60.0,  false, 40",
        "52,  ,      false, 52",
        "  ,  ,      true,  "
    })
    @DisplayName("the match follows the level when ranked: 75 or more exactly when good")
    void levelMatch(Integer timing, Double rank, boolean good, Integer expected) {
        assertThat(TideFactDeriver.levelMatch(timing, rank, good)).isEqualTo(expected);
    }

    @Test
    @DisplayName("derive serves the level figure as the match for a ranked place")
    void derivedMatchFollowsRank() {
        when(tideLevelIndex.rank(LOC, LAT, LON, LEVEL, true)).thenReturn(OptionalDouble.of(25.0));

        assertThat(derive(Set.of(TideType.HIGH), false, LEVEL).tideMatch()).isEqualTo(75);
    }
}
