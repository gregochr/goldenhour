package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for each step of {@link TideStatsCalculator}.
 */
@ExtendWith(MockitoExtension.class)
class TideStatsCalculatorTest {

    private static final Long LOCATION_ID = 7L;
    private static final LocalDate CUTOFF_DATE = LocalDate.of(2026, 3, 29);
    private static final LocalDateTime CUTOFF = LocalDateTime.of(2026, 3, 29, 0, 0);

    @Mock
    private TideExtremeRepository repository;

    private BigDecimal bd(String value) {
        return new BigDecimal(value);
    }

    private Object[] agg(Object avg, Object max, Object min, Object count) {
        return new Object[] {avg, max, min, count};
    }

    private void stubStats(Object[] high, Object[] low) {
        when(repository.findHeightStatsByLocationIdAndTypeBefore(LOCATION_ID, TideExtremeType.HIGH, CUTOFF))
                .thenReturn(high);
        when(repository.findHeightStatsByLocationIdAndTypeBefore(LOCATION_ID, TideExtremeType.LOW, CUTOFF))
                .thenReturn(low);
    }

    // ------------------------------------------------------------------ compute

    @Test
    @DisplayName("compute: no HIGH and no LOW rows gives empty and never asks for the height list")
    void compute_noRows_isEmptyAndReadsOnlyTheTwoAggregates() {
        stubStats(agg(null, null, null, 0L), agg(null, null, null, 0L));

        Optional<TideStats> result = new TideStatsCalculator(repository).compute(LOCATION_ID, CUTOFF_DATE);

        assertThat(result).isEmpty();
        var order = inOrder(repository);
        order.verify(repository).findHeightStatsByLocationIdAndTypeBefore(LOCATION_ID, TideExtremeType.HIGH, CUTOFF);
        order.verify(repository).findHeightStatsByLocationIdAndTypeBefore(LOCATION_ID, TideExtremeType.LOW, CUTOFF);
        verifyNoMoreInteractions(repository);
    }

    @Test
    @DisplayName("compute: a high-only sample reports high figures, null low figures and no range")
    void compute_highOnly_reportsHighFiguresOnly() {
        stubStats(agg(2.0, bd("3.100"), bd("1.000"), 5L), agg(null, null, null, null));

        TideStats stats = new TideStatsCalculator(repository).compute(LOCATION_ID, CUTOFF_DATE).orElseThrow();

        assertThat(stats).isEqualTo(new TideStats(
                bd("2.000"), bd("3.100"), null, null, 5L,
                null, null, null, null,
                0L, null, null, null, 0L));
        verifyNoMoreInteractions(repository);
    }

    @Test
    @DisplayName("compute: a low-only sample reports low figures, null high figures and no range")
    void compute_lowOnly_reportsLowFiguresOnly() {
        stubStats(new Object[0], agg(0.5, bd("1.200"), bd("-0.250"), 4L));

        TideStats stats = new TideStatsCalculator(repository).compute(LOCATION_ID, CUTOFF_DATE).orElseThrow();

        assertThat(stats).isEqualTo(new TideStats(
                null, null, bd("0.500"), bd("-0.250"), 4L,
                null, null, null, null,
                0L, null, null, null, 0L));
    }

    @Test
    @DisplayName("compute: one result row wrapped in another array (H2) is unwrapped before use")
    void compute_nestedRows_areUnwrapped() {
        stubStats(new Object[] {agg(bd("2.500"), bd("3.000"), bd("2.000"), 3L)},
                new Object[] {agg(bd("0.500"), bd("1.000"), bd("0.250"), 2L)});

        TideStats stats = new TideStatsCalculator(repository).compute(LOCATION_ID, CUTOFF_DATE).orElseThrow();

        assertThat(stats).isEqualTo(new TideStats(
                bd("2.500"), bd("3.000"), bd("0.500"), bd("0.250"), 5L,
                bd("2.000"), null, null, null,
                0L, null, null, null, 0L));
    }

    @Test
    @DisplayName("compute: 27 past high waters is below one cycle, so every threshold is withheld")
    void compute_twentySevenHighs_withholdsThresholds() {
        stubStats(agg(bd("3.000"), bd("4.000"), bd("2.000"), 27L), agg(bd("0.400"), bd("1.000"), bd("0.100"), 10L));

        TideStats stats = new TideStatsCalculator(repository).compute(LOCATION_ID, CUTOFF_DATE).orElseThrow();

        assertThat(stats).isEqualTo(new TideStats(
                bd("3.000"), bd("4.000"), bd("0.400"), bd("0.100"), 37L,
                bd("2.600"), null, null, null,
                0L, null, null, null, 0L));
        verifyNoMoreInteractions(repository);
    }

    @Test
    @DisplayName("compute: 28 past high waters derives p75, p90, p95, spring and king figures exactly")
    void compute_twentyEightHighs_derivesThresholds() {
        stubStats(agg(bd("3.000"), bd("5.000"), bd("1.000"), 28L), agg(bd("0.400"), bd("1.000"), bd("0.100"), 2L));
        when(repository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(LOCATION_ID, TideExtremeType.HIGH, CUTOFF))
                .thenReturn(List.of(bd("1.000"), bd("2.000"), bd("3.000"), bd("4.000"), bd("5.000")));

        TideStats stats = new TideStatsCalculator(repository).compute(LOCATION_ID, CUTOFF_DATE).orElseThrow();

        // avgHigh 3.000 x 1.25 = 3.750; heights above it: 4 and 5, so 2 / 28 = 0.0714 -> 0.071.
        // Ranks over five heights: p75 -> 3.0 (4.000); p90 -> 3.6 (4.600); p95 -> 3.8 (4.800); above 4.800: 5 only.
        assertThat(stats).isEqualTo(new TideStats(
                bd("3.000"), bd("5.000"), bd("0.400"), bd("0.100"), 30L,
                bd("2.600"), bd("4.000"), bd("4.600"), bd("4.800"),
                2L, bd("0.071"), bd("3.750"), bd("4.800"), 1L));
        var order = inOrder(repository);
        order.verify(repository).findHeightStatsByLocationIdAndTypeBefore(LOCATION_ID, TideExtremeType.HIGH, CUTOFF);
        order.verify(repository).findHeightStatsByLocationIdAndTypeBefore(LOCATION_ID, TideExtremeType.LOW, CUTOFF);
        order.verify(repository).findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                LOCATION_ID, TideExtremeType.HIGH, CUTOFF);
        verifyNoMoreInteractions(repository);
    }

    @Test
    @DisplayName("compute: the cutoff is the start of the given date, so the sample never includes today")
    void compute_cutoffIsStartOfGivenDate() {
        LocalDateTime other = LocalDateTime.of(2026, 10, 25, 0, 0);
        when(repository.findHeightStatsByLocationIdAndTypeBefore(LOCATION_ID, TideExtremeType.HIGH, other))
                .thenReturn(agg(null, null, null, 0L));
        when(repository.findHeightStatsByLocationIdAndTypeBefore(LOCATION_ID, TideExtremeType.LOW, other))
                .thenReturn(agg(null, null, null, 0L));

        assertThat(new TideStatsCalculator(repository).compute(LOCATION_ID, LocalDate.of(2026, 10, 25))).isEmpty();
    }

    @Test
    @DisplayName("compute: a non-Long count is a ClassCastException, as the inline cast always was")
    void compute_integerCount_throwsClassCast() {
        stubStats(agg(bd("1.000"), bd("1.000"), bd("1.000"), 3), agg(null, null, null, 0L));

        assertThatThrownBy(() -> new TideStatsCalculator(repository).compute(LOCATION_ID, CUTOFF_DATE))
                .isInstanceOf(ClassCastException.class);
    }

    // ------------------------------------------------------------------ steps

    @Test
    @DisplayName("unwrapNested: a single nested array is unwrapped; any other shape is returned as is")
    void unwrapNested_branches() {
        Object[] inner = agg(1, 2, 3, 4L);
        Object[] twoElements = new Object[] {inner, inner};
        Object[] oneScalar = new Object[] {"x"};
        Object[] empty = new Object[0];

        assertThat(TideStatsCalculator.unwrapNested(new Object[] {inner})).isSameAs(inner);
        assertThat(TideStatsCalculator.unwrapNested(twoElements)).isSameAs(twoElements);
        assertThat(TideStatsCalculator.unwrapNested(oneScalar)).isSameAs(oneScalar);
        assertThat(TideStatsCalculator.unwrapNested(empty)).isSameAs(empty);
    }

    @Test
    @DisplayName("countOf: reads index 3 as a Long; a short array or a null count is zero")
    void countOf_branches() {
        assertThat(TideStatsCalculator.countOf(agg(1, 2, 3, 9L))).isEqualTo(9L);
        assertThat(TideStatsCalculator.countOf(agg(1, 2, 3, null))).isZero();
        assertThat(TideStatsCalculator.countOf(new Object[] {1, 2, 3})).isZero();
        assertThat(TideStatsCalculator.countOf(new Object[0])).isZero();
    }

    @Test
    @DisplayName("valueWhenPresent: converts the indexed cell when the count is positive, else null")
    void valueWhenPresent_branches() {
        Object[] row = agg(1.5, bd("2.000"), null, 3L);

        assertThat(TideStatsCalculator.valueWhenPresent(3L, row, 0)).isEqualTo(bd("1.500"));
        assertThat(TideStatsCalculator.valueWhenPresent(3L, row, 1)).isEqualTo(bd("2.000"));
        assertThat(TideStatsCalculator.valueWhenPresent(3L, row, 2)).isNull();
        assertThat(TideStatsCalculator.valueWhenPresent(0L, row, 0)).isNull();
    }

    @Test
    @DisplayName("averageRange: high minus low to three places half-up; null when either side is missing")
    void averageRange_branches() {
        assertThat(TideStatsCalculator.averageRange(bd("3.0005"), bd("0.0000"))).isEqualTo(bd("3.001"));
        assertThat(TideStatsCalculator.averageRange(bd("3.0004"), bd("0.0000"))).isEqualTo(bd("3.000"));
        assertThat(TideStatsCalculator.averageRange(null, bd("1.000"))).isNull();
        assertThat(TideStatsCalculator.averageRange(bd("1.000"), null)).isNull();
    }

    @Test
    @DisplayName("thresholds: below 28 highs returns the shared empty thresholds without querying")
    void thresholds_belowFloor_isNone() {
        TideStatsCalculator.Thresholds result =
                new TideStatsCalculator(repository).thresholds(LOCATION_ID, CUTOFF, bd("3.000"), 27L);

        assertThat(result).isSameAs(TideStatsCalculator.Thresholds.NONE);
        assertThat(result).isEqualTo(new TideStatsCalculator.Thresholds(null, null, null, 0L, null, null, 0L));
        verifyNoMoreInteractions(repository);
    }

    @Test
    @DisplayName("thresholds: a height equal to the spring threshold or to P95 is not counted")
    void thresholds_equalityIsNotAbove() {
        when(repository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(LOCATION_ID, TideExtremeType.HIGH, CUTOFF))
                .thenReturn(List.of(bd("3.750"), bd("3.750")));

        TideStatsCalculator.Thresholds result =
                new TideStatsCalculator(repository).thresholds(LOCATION_ID, CUTOFF, bd("3.000"), 28L);

        assertThat(result).isEqualTo(new TideStatsCalculator.Thresholds(
                bd("3.750"), bd("3.750"), bd("3.750"), 0L, bd("0.000"), bd("3.750"), 0L));
    }

    @Test
    @DisplayName("countAbove: counts only heights strictly greater than the threshold")
    void countAbove_isStrict() {
        List<BigDecimal> heights = List.of(bd("1.000"), bd("2.000"), bd("2.0"), bd("2.001"), bd("3.000"));

        assertThat(TideStatsCalculator.countAbove(heights, bd("2.000"))).isEqualTo(2L);
        assertThat(TideStatsCalculator.countAbove(List.of(), bd("2.000"))).isZero();
    }

    // ------------------------------------------------------------------ percentile / toBigDecimal

    @Test
    @DisplayName("percentile: a single value is returned as is, whatever the percentile")
    void percentile_singleValue() {
        BigDecimal only = bd("2.5");

        assertThat(TideStatsCalculator.percentile(List.of(only), 95)).isSameAs(only);
    }

    @Test
    @DisplayName("percentile: interpolates linearly between ranks and rounds half-up to three places")
    void percentile_interpolates() {
        List<BigDecimal> sorted = List.of(bd("1.000"), bd("2.000"), bd("4.000"));

        // 50th of three values: rank exactly 1 -> the middle value.
        assertThat(TideStatsCalculator.percentile(sorted, 50)).isEqualTo(bd("2.000"));
        // 75th: rank 1.5 -> 2 + 0.5 * 2 = 3.
        assertThat(TideStatsCalculator.percentile(sorted, 75)).isEqualTo(bd("3.000"));
        // 100th: rank 2, upper clamps to the last index.
        assertThat(TideStatsCalculator.percentile(sorted, 100)).isEqualTo(bd("4.000"));
        // 0th: the first value.
        assertThat(TideStatsCalculator.percentile(sorted, 0)).isEqualTo(bd("1.000"));
    }

    @Test
    @DisplayName("toBigDecimal: null stays null, a BigDecimal is untouched, other numbers and text go to scale 3")
    void toBigDecimal_branches() {
        BigDecimal exact = bd("1.23456");

        assertThat(TideStatsCalculator.toBigDecimal(null)).isNull();
        assertThat(TideStatsCalculator.toBigDecimal(exact)).isSameAs(exact);
        assertThat(TideStatsCalculator.toBigDecimal(2.0005)).isEqualTo(bd("2.001"));
        assertThat(TideStatsCalculator.toBigDecimal(4)).isEqualTo(bd("4.000"));
        assertThat(TideStatsCalculator.toBigDecimal("1.2344")).isEqualTo(bd("1.234"));
        assertThat(TideStatsCalculator.toBigDecimal("1.2345")).isEqualTo(bd("1.235"));
    }
}
