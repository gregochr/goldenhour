package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideStatisticalSize;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.TideData;
import com.gregochr.goldenhour.model.TideDerivation;
import com.gregochr.goldenhour.model.TideStats;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * What {@link TideFactDeriver} takes from a location's tide statistics: each height test on its own, the two
 * threshold figures passed through, and the answers when a statistic or the statistics are missing.
 */
class TideFactDeriverStatsTest {

    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 6, 21, 20, 47);

    private final TideService tideService = mock(TideService.class);
    private final LunarPhaseService lunar = mock(LunarPhaseService.class);
    private final SolarService solar = mock(SolarService.class);

    @BeforeEach
    void setUp() {
        when(solar.goldenBlueWindow(anyDouble(), anyDouble(), any(), anyBoolean())).thenReturn(
                new SolarService.SolarWindow(EVENT.minusMinutes(30), EVENT, EVENT.minusMinutes(30), EVENT));
    }

    private TideDerivation derive(BigDecimal height, Optional<TideStats> stats) {
        TideData tide = new TideData(TideState.HIGH, false, EVENT.plusMinutes(20), height,
                EVENT.plusHours(6), BigDecimal.ONE, EVENT.plusMinutes(20), EVENT.minusHours(6));
        when(tideService.deriveDualWindowTideData(anyLong(), any(), anyLong(), anyLong()))
                .thenReturn(Optional.of(new TideService.DualWindowTideData(tide, tide)));
        when(tideService.getTideStats(7L)).thenReturn(stats);
        return new TideFactDeriver(tideService, lunar, solar)
                .derive(7L, EVENT, Set.of(TideType.HIGH), 55.0, -1.6, TargetType.SUNSET).orElseThrow();
    }

    private static TideStats stats(String p95, String spring, String range) {
        BigDecimal p = p95 == null ? null : new BigDecimal(p95);
        BigDecimal s = spring == null ? null : new BigDecimal(spring);
        BigDecimal r = range == null ? null : new BigDecimal(range);
        return new TideStats(BigDecimal.ONE, BigDecimal.TEN, BigDecimal.ONE, BigDecimal.ONE, 200, r,
                BigDecimal.ONE, BigDecimal.ONE, p, 10, BigDecimal.ONE, s, p, 5);
    }

    @Test
    @DisplayName("both figures are passed through, and a height on each threshold is not above it")
    void exactBoundaries() {
        TideDerivation onP95 = derive(new BigDecimal("5.50"), Optional.of(stats("5.50", "5.00", "3.10")));
        assertThat(onP95.heightAboveP95()).isFalse();
        assertThat(onP95.heightAboveSpringThreshold()).isTrue();
        assertThat(onP95.springTideThresholdMetres()).isEqualByComparingTo("5.00");
        assertThat(onP95.avgRangeMetres()).isEqualByComparingTo("3.10");

        TideDerivation onSpring = derive(new BigDecimal("5.00"), Optional.of(stats("5.50", "5.00", "3.10")));
        assertThat(onSpring.heightAboveSpringThreshold()).isFalse();
        assertThat(onSpring.statisticalSize()).isNull();
    }

    @Test
    @DisplayName("a missing P95 silences only the P95 test")
    void noP95() {
        TideDerivation d = derive(new BigDecimal("9.00"), Optional.of(stats(null, "5.00", null)));
        assertThat(d.heightAboveP95()).isFalse();
        assertThat(d.heightAboveSpringThreshold()).isTrue();
        assertThat(d.avgRangeMetres()).isNull();
        assertThat(d.statisticalSize()).isEqualTo(TideStatisticalSize.EXTRA_HIGH);
    }

    @Test
    @DisplayName("a missing spring threshold silences only the spring test")
    void noSpringThreshold() {
        TideDerivation d = derive(new BigDecimal("9.00"), Optional.of(stats("5.50", null, "3.10")));
        assertThat(d.heightAboveP95()).isTrue();
        assertThat(d.heightAboveSpringThreshold()).isFalse();
        assertThat(d.springTideThresholdMetres()).isNull();
        assertThat(d.statisticalSize()).isEqualTo(TideStatisticalSize.EXTRA_EXTRA_HIGH);
    }

    @Test
    @DisplayName("with no statistics, or no height, neither figure is carried")
    void nothingToTest() {
        TideDerivation noStats = derive(new BigDecimal("9.00"), Optional.empty());
        assertThat(noStats.springTideThresholdMetres()).isNull();
        assertThat(noStats.avgRangeMetres()).isNull();

        TideDerivation noHeight = derive(null, Optional.of(stats("5.50", "5.00", "3.10")));
        assertThat(noHeight.springTideThresholdMetres()).isNull();
        assertThat(noHeight.avgRangeMetres()).isNull();
        assertThat(noHeight.heightAboveP95()).isFalse();
        verify(tideService, never()).calculateTideAligned(null, null);
    }
}
