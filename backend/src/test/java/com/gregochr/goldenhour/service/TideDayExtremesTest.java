package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.service.TideDayExtremes.DayTides;
import com.gregochr.goldenhour.service.TideDayExtremes.Point;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.OptionalDouble;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for {@link TideDayExtremes}: what makes a Europe/London day drawable, and how
 * a stored UTC extreme becomes minutes past local midnight. Every expected figure is written out by
 * hand.
 */
class TideDayExtremesTest {

    private static final LocalDate JAN_27 = LocalDate.of(2026, 1, 27);

    private static TideExtremeEntity extreme(LocalDateTime utc, TideExtremeType type, String metres) {
        return TideExtremeEntity.builder().locationId(1L).eventTime(utc).type(type)
                .heightMetres(metres == null ? null : new BigDecimal(metres)).build();
    }

    private static TideExtremeEntity high(LocalDateTime utc, String metres) {
        return extreme(utc, TideExtremeType.HIGH, metres);
    }

    private static TideExtremeEntity low(LocalDateTime utc, String metres) {
        return extreme(utc, TideExtremeType.LOW, metres);
    }

    // ── dayTides ──────────────────────────────────────────────────────────────

    @Test
    @DisplayName("dayTides of a location with no extremes list is null")
    void dayTides_nullExtremes_isNull() {
        assertThat(TideDayExtremes.dayTides(null, JAN_27)).isNull();
    }

    @Test
    @DisplayName("dayTides of an empty list is null: no high, no low")
    void dayTides_emptyList_isNull() {
        assertThat(TideDayExtremes.dayTides(List.of(), JAN_27)).isNull();
    }

    @Test
    @DisplayName("dayTides reduces a complete day to sorted clock-minute points with its high and low")
    void dayTides_completeDay_isSortedWithHighAndLow() {
        List<TideExtremeEntity> extremes = List.of(
                high(JAN_27.atTime(10, 40), "5.0"),
                low(JAN_27.atTime(16, 50), "0.75"),
                low(JAN_27.atTime(4, 30), "0.5"));

        DayTides day = TideDayExtremes.dayTides(extremes, JAN_27);

        assertThat(day.points()).containsExactly(
                new Point(TideExtremeType.LOW, 270, 0.5),
                new Point(TideExtremeType.HIGH, 640, 5.0),
                new Point(TideExtremeType.LOW, 1010, 0.75));
        assertThat(day.high()).isEqualTo(5.0);
        assertThat(day.low()).isEqualTo(0.5);
        assertThat(day.range()).isEqualTo(4.5);
    }

    @Test
    @DisplayName("dayTides takes the highest high and the lowest low when a day has several")
    void dayTides_severalOfEach_takesExtremesOfExtremes() {
        List<TideExtremeEntity> extremes = List.of(
                high(JAN_27.atTime(1, 0), "4.0"),
                high(JAN_27.atTime(13, 0), "4.5"),
                low(JAN_27.atTime(7, 0), "1.0"),
                low(JAN_27.atTime(19, 0), "0.25"));

        DayTides day = TideDayExtremes.dayTides(extremes, JAN_27);

        assertThat(day.high()).isEqualTo(4.5);
        assertThat(day.low()).isEqualTo(0.25);
        assertThat(day.range()).isEqualTo(4.25);
    }

    @Test
    @DisplayName("dayTides leaves out an extreme that falls on another local day")
    void dayTides_otherDay_isExcluded() {
        List<TideExtremeEntity> extremes = List.of(
                high(JAN_27.atTime(10, 0), "5.0"),
                low(JAN_27.atTime(16, 0), "0.5"),
                high(JAN_27.plusDays(1).atTime(10, 0), "9.0"),
                low(JAN_27.minusDays(1).atTime(16, 0), "0.0"));

        DayTides day = TideDayExtremes.dayTides(extremes, JAN_27);

        assertThat(day.points()).hasSize(2);
        assertThat(day.high()).isEqualTo(5.0);
        assertThat(day.low()).isEqualTo(0.5);
    }

    @Test
    @DisplayName("dayTides skips an extreme with no height, which can leave the day without a high")
    void dayTides_nullHeight_isSkipped() {
        List<TideExtremeEntity> extremes = List.of(
                high(JAN_27.atTime(10, 0), null),
                low(JAN_27.atTime(16, 0), "0.5"));

        assertThat(TideDayExtremes.dayTides(extremes, JAN_27)).isNull();
    }

    @Test
    @DisplayName("dayTides of a day with only high waters is null")
    void dayTides_onlyHighs_isNull() {
        List<TideExtremeEntity> extremes = List.of(
                high(JAN_27.atTime(4, 0), "5.0"), high(JAN_27.atTime(16, 0), "5.1"));

        assertThat(TideDayExtremes.dayTides(extremes, JAN_27)).isNull();
    }

    @Test
    @DisplayName("dayTides of a day with only low waters is null")
    void dayTides_onlyLows_isNull() {
        List<TideExtremeEntity> extremes = List.of(
                low(JAN_27.atTime(4, 0), "0.5"), low(JAN_27.atTime(16, 0), "0.4"));

        assertThat(TideDayExtremes.dayTides(extremes, JAN_27)).isNull();
    }

    @Test
    @DisplayName("dayTides keeps a typeless extreme as a point but it supplies neither high nor low")
    void dayTides_nullType_countsAsNeither() {
        List<TideExtremeEntity> extremes = List.of(
                extreme(JAN_27.atTime(4, 0), null, "9.0"),
                high(JAN_27.atTime(10, 0), "5.0"),
                low(JAN_27.atTime(16, 0), "0.5"));

        DayTides day = TideDayExtremes.dayTides(extremes, JAN_27);

        assertThat(day.points()).hasSize(3);
        assertThat(day.high()).isEqualTo(5.0);
        assertThat(day.low()).isEqualTo(0.5);
    }

    @Test
    @DisplayName("dayTides drops the seconds: 10:40:59 is minute 640")
    void dayTides_secondsAreTruncated() {
        List<TideExtremeEntity> extremes = List.of(
                high(JAN_27.atTime(10, 40, 59), "5.0"), low(JAN_27.atTime(16, 0), "0.5"));

        assertThat(TideDayExtremes.dayTides(extremes, JAN_27).points().get(0).minutes())
                .isEqualTo(640);
    }

    @Test
    @DisplayName("dayTides in BST shifts a stored UTC extreme an hour on, and across midnight")
    void dayTides_summerTime_shiftsAnHour() {
        LocalDate july15 = LocalDate.of(2026, 7, 15);
        List<TideExtremeEntity> extremes = List.of(
                low(LocalDateTime.of(2026, 7, 14, 23, 30), "0.5"),
                high(LocalDateTime.of(2026, 7, 15, 3, 30), "5.0"));

        DayTides day = TideDayExtremes.dayTides(extremes, july15);

        assertThat(day.points()).containsExactly(
                new Point(TideExtremeType.LOW, 30, 0.5),
                new Point(TideExtremeType.HIGH, 270, 5.0));
    }

    @Test
    @DisplayName("dayTides on the spring clock change: 00:30 UTC is 00:30, 01:30 UTC is 02:30")
    void dayTides_springForwardDay_skipsTheLostHour() {
        LocalDate march29 = LocalDate.of(2026, 3, 29);
        List<TideExtremeEntity> extremes = List.of(
                low(LocalDateTime.of(2026, 3, 29, 0, 30), "0.5"),
                high(LocalDateTime.of(2026, 3, 29, 1, 30), "5.0"),
                low(LocalDateTime.of(2026, 3, 28, 23, 30), "0.25"));

        DayTides day = TideDayExtremes.dayTides(extremes, march29);

        assertThat(day.points()).containsExactly(
                new Point(TideExtremeType.LOW, 30, 0.5),
                new Point(TideExtremeType.HIGH, 150, 5.0));
    }

    @Test
    @DisplayName("dayTides on the autumn clock change: 00:30 UTC and 01:30 UTC both read 01:30")
    void dayTides_fallBackDay_repeatsTheHour() {
        LocalDate oct25 = LocalDate.of(2026, 10, 25);
        List<TideExtremeEntity> extremes = List.of(
                low(LocalDateTime.of(2026, 10, 24, 23, 30), "0.25"),
                high(LocalDateTime.of(2026, 10, 25, 0, 30), "5.0"),
                low(LocalDateTime.of(2026, 10, 25, 1, 30), "0.5"));

        DayTides day = TideDayExtremes.dayTides(extremes, oct25);

        assertThat(day.points()).containsExactly(
                new Point(TideExtremeType.LOW, 30, 0.25),
                new Point(TideExtremeType.HIGH, 90, 5.0),
                new Point(TideExtremeType.LOW, 90, 0.5));
    }

    @Test
    @DisplayName("dayTides across a year boundary keeps 23:59 on 31 December and drops 00:00 on 1 January")
    void dayTides_yearBoundary_usesLocalDay() {
        LocalDate dec31 = LocalDate.of(2026, 12, 31);
        List<TideExtremeEntity> extremes = List.of(
                high(LocalDateTime.of(2026, 12, 31, 23, 59), "5.0"),
                low(LocalDateTime.of(2026, 12, 31, 12, 0), "0.5"),
                low(LocalDateTime.of(2027, 1, 1, 0, 0), "0.0"));

        DayTides day = TideDayExtremes.dayTides(extremes, dec31);

        assertThat(day.points()).containsExactly(
                new Point(TideExtremeType.LOW, 720, 0.5),
                new Point(TideExtremeType.HIGH, 1439, 5.0));
    }

    // ── rangeOn ───────────────────────────────────────────────────────────────

    @Test
    @DisplayName("rangeOn of no extremes is empty")
    void rangeOn_nullExtremes_isEmpty() {
        assertThat(TideDayExtremes.rangeOn(null, JAN_27)).isEmpty();
    }

    @Test
    @DisplayName("rangeOn of a day that cannot be drawn is empty")
    void rangeOn_incompleteDay_isEmpty() {
        assertThat(TideDayExtremes.rangeOn(List.of(high(JAN_27.atTime(10, 0), "5.0")), JAN_27))
                .isEmpty();
    }

    @Test
    @DisplayName("rangeOn of a drawable day is its range in metres")
    void rangeOn_drawableDay_isRange() {
        List<TideExtremeEntity> extremes = List.of(
                high(JAN_27.atTime(10, 0), "5.0"), low(JAN_27.atTime(16, 0), "0.5"));

        assertThat(TideDayExtremes.rangeOn(extremes, JAN_27)).hasValue(4.5);
    }

    // ── peakOf ────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("peakOf is the biggest range across the dates, skipping a day that cannot be drawn")
    void peakOf_skipsUndrawableDays() {
        LocalDate day2 = JAN_27.plusDays(1);
        LocalDate day3 = JAN_27.plusDays(2);
        List<TideExtremeEntity> extremes = List.of(
                high(JAN_27.atTime(10, 0), "5.0"), low(JAN_27.atTime(16, 0), "0.5"),
                high(day2.atTime(10, 0), "6.0"), low(day2.atTime(16, 0), "0.5"),
                high(day3.atTime(10, 0), "9.0"));

        assertThat(TideDayExtremes.peakOf(List.of(JAN_27, day2, day3), extremes)).hasValue(5.5);
    }

    @Test
    @DisplayName("peakOf is empty when no date is drawable")
    void peakOf_noDrawableDay_isEmpty() {
        assertThat(TideDayExtremes.peakOf(List.of(JAN_27), List.of())).isEqualTo(OptionalDouble.empty());
    }

    @Test
    @DisplayName("peakOf is empty when the location has no extremes at all")
    void peakOf_nullExtremes_isEmpty() {
        assertThat(TideDayExtremes.peakOf(List.of(JAN_27), null)).isEqualTo(OptionalDouble.empty());
    }

    @Test
    @DisplayName("peakOf is empty for no dates")
    void peakOf_noDates_isEmpty() {
        assertThat(TideDayExtremes.peakOf(List.of(), List.of(high(JAN_27.atTime(10, 0), "5.0"))))
                .isEqualTo(OptionalDouble.empty());
    }
}
