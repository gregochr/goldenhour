package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.model.TideData;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for each step of {@link TideClassifier}.
 */
class TideClassifierTest {

    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 3, 29, 12, 0);

    private TideExtremeEntity extreme(LocalDateTime time, TideExtremeType type, String height) {
        return TideExtremeEntity.builder()
                .locationId(1L)
                .eventTime(time)
                .type(type)
                .heightMetres(new BigDecimal(height))
                .build();
    }

    private TideExtremeEntity high(LocalDateTime time, String height) {
        return extreme(time, TideExtremeType.HIGH, height);
    }

    private TideExtremeEntity low(LocalDateTime time, String height) {
        return extreme(time, TideExtremeType.LOW, height);
    }

    // ------------------------------------------------------------------ classifyTideState

    @Test
    @DisplayName("classifyTideState: a HIGH exactly at the window edge is HIGH")
    void classifyTideState_highAtEdge_isHigh() {
        List<TideExtremeEntity> extremes = List.of(high(EVENT.plusMinutes(60), "5.000"));

        assertThat(TideClassifier.classifyTideState(extremes, EVENT, 60)).isEqualTo(TideState.HIGH);
    }

    @Test
    @DisplayName("classifyTideState: a HIGH one minute outside the window is MID")
    void classifyTideState_highJustOutside_isMid() {
        List<TideExtremeEntity> extremes = List.of(high(EVENT.minusMinutes(61), "5.000"));

        assertThat(TideClassifier.classifyTideState(extremes, EVENT, 60)).isEqualTo(TideState.MID);
    }

    @Test
    @DisplayName("classifyTideState: a LOW within the window with no HIGH is LOW")
    void classifyTideState_lowOnly_isLow() {
        List<TideExtremeEntity> extremes = List.of(low(EVENT.minusMinutes(30), "0.500"));

        assertThat(TideClassifier.classifyTideState(extremes, EVENT, 60)).isEqualTo(TideState.LOW);
    }

    @Test
    @DisplayName("classifyTideState: a HIGH and a LOW both in the window is HIGH (HIGH is tested first)")
    void classifyTideState_highAndLow_isHigh() {
        List<TideExtremeEntity> extremes = List.of(
                low(EVENT.minusMinutes(5), "0.500"), high(EVENT.plusMinutes(5), "5.000"));

        assertThat(TideClassifier.classifyTideState(extremes, EVENT, 60)).isEqualTo(TideState.HIGH);
    }

    @Test
    @DisplayName("classifyTideState: no extremes at all is MID")
    void classifyTideState_empty_isMid() {
        assertThat(TideClassifier.classifyTideState(List.of(), EVENT, 60)).isEqualTo(TideState.MID);
    }

    // ------------------------------------------------------------------ nextAfter

    @Test
    @DisplayName("nextAfter: an extreme at the event time is not after it; the first later one of the type wins")
    void nextAfter_isStrictlyAfterAndFirstInListOrder() {
        TideExtremeEntity atEvent = high(EVENT, "4.000");
        TideExtremeEntity firstLater = high(EVENT.plusHours(1), "4.100");
        TideExtremeEntity secondLater = high(EVENT.plusHours(2), "4.200");
        List<TideExtremeEntity> extremes = List.of(
                atEvent, low(EVENT.plusMinutes(10), "0.300"), firstLater, secondLater);

        assertThat(TideClassifier.nextAfter(extremes, TideExtremeType.HIGH, EVENT)).isSameAs(firstLater);
    }

    @Test
    @DisplayName("nextAfter: nothing of that type after the event is null")
    void nextAfter_none_isNull() {
        List<TideExtremeEntity> extremes = List.of(high(EVENT.minusHours(1), "4.000"), high(EVENT, "4.100"));

        assertThat(TideClassifier.nextAfter(extremes, TideExtremeType.HIGH, EVENT)).isNull();
        assertThat(TideClassifier.nextAfter(extremes, TideExtremeType.LOW, EVENT)).isNull();
        assertThat(TideClassifier.nextAfter(List.of(), TideExtremeType.HIGH, EVENT)).isNull();
    }

    // ------------------------------------------------------------------ findNearestExtreme

    @Test
    @DisplayName("findNearestExtreme: picks the closest of the type, before or after the event")
    void findNearestExtreme_picksClosest() {
        List<TideExtremeEntity> extremes = List.of(
                high(EVENT.minusHours(5), "4.000"),
                high(EVENT.plusHours(2), "4.100"),
                low(EVENT.plusMinutes(1), "0.300"));

        assertThat(TideClassifier.findNearestExtreme(extremes, TideExtremeType.HIGH, EVENT))
                .isEqualTo(EVENT.plusHours(2));
        assertThat(TideClassifier.findNearestExtreme(extremes, TideExtremeType.LOW, EVENT))
                .isEqualTo(EVENT.plusMinutes(1));
    }

    @Test
    @DisplayName("findNearestExtreme: exactly 12 hours away counts, 12 hours and a minute does not")
    void findNearestExtreme_twelveHourBoundary() {
        assertThat(TideClassifier.findNearestExtreme(
                List.of(high(EVENT.minusHours(12), "4.000")), TideExtremeType.HIGH, EVENT))
                .isEqualTo(EVENT.minusHours(12));
        assertThat(TideClassifier.findNearestExtreme(
                List.of(high(EVENT.plusHours(12).plusMinutes(1), "4.000")), TideExtremeType.HIGH, EVENT))
                .isNull();
    }

    @Test
    @DisplayName("findNearestExtreme: two equally close extremes resolve to the earlier in list order")
    void findNearestExtreme_tieKeepsFirst() {
        List<TideExtremeEntity> extremes = List.of(
                high(EVENT.minusHours(1), "4.000"), high(EVENT.plusHours(1), "4.100"));

        assertThat(TideClassifier.findNearestExtreme(extremes, TideExtremeType.HIGH, EVENT))
                .isEqualTo(EVENT.minusHours(1));
    }

    @Test
    @DisplayName("findNearestExtreme: no extremes, or none of the type, is null")
    void findNearestExtreme_none_isNull() {
        assertThat(TideClassifier.findNearestExtreme(List.of(), TideExtremeType.HIGH, EVENT)).isNull();
        assertThat(TideClassifier.findNearestExtreme(
                List.of(low(EVENT, "0.300")), TideExtremeType.HIGH, EVENT)).isNull();
    }

    // ------------------------------------------------------------------ midpoint

    @Test
    @DisplayName("computeMidpointOffsetMinutes: fewer than two extremes is null")
    void computeMidpointOffsetMinutes_underTwo_isNull() {
        assertThat(TideClassifier.computeMidpointOffsetMinutes(List.of(), EVENT)).isNull();
        assertThat(TideClassifier.computeMidpointOffsetMinutes(List.of(high(EVENT, "4.000")), EVENT)).isNull();
    }

    @Test
    @DisplayName("computeMidpointOffsetMinutes: signed minutes to the midpoint, positive when it is later")
    void computeMidpointOffsetMinutes_signed() {
        // Pair 06:00-12:00 has midpoint 09:00: three hours before an 12:00 event, so -180.
        List<TideExtremeEntity> before = List.of(
                high(EVENT.minusHours(6), "4.000"), low(EVENT, "0.300"));
        // Pair 12:00-18:00 has midpoint 15:00, three hours after: +180.
        List<TideExtremeEntity> after = List.of(high(EVENT, "4.000"), low(EVENT.plusHours(6), "0.300"));

        assertThat(TideClassifier.computeMidpointOffsetMinutes(before, EVENT)).isEqualTo(-180L);
        assertThat(TideClassifier.computeMidpointOffsetMinutes(after, EVENT)).isEqualTo(180L);
    }

    @Test
    @DisplayName("computeMidpointOffsetMinutes: the pair with the smallest distance wins; a tie keeps the first")
    void computeMidpointOffsetMinutes_smallestAbsoluteWins_tieKeepsFirst() {
        // Midpoints: 09:00 (-180), 12:30 (+30), 15:30 (+210).
        List<TideExtremeEntity> extremes = List.of(
                high(EVENT.minusHours(6), "4.000"), low(EVENT, "0.300"),
                high(EVENT.plusHours(1), "4.000"), low(EVENT.plusHours(6), "0.300"));
        // Midpoints -30 then +30: the strictly-smaller test keeps the first.
        List<TideExtremeEntity> tie = List.of(
                high(EVENT.minusHours(1), "4.000"), low(EVENT.minusMinutes(0), "0.300"),
                high(EVENT.plusHours(1), "4.000"));

        assertThat(TideClassifier.computeMidpointOffsetMinutes(extremes, EVENT)).isEqualTo(30L);
        assertThat(TideClassifier.computeMidpointOffsetMinutes(tie, EVENT)).isEqualTo(-30L);
    }

    @Test
    @DisplayName("computeMidpointOffsetMinutes: an odd number of seconds between extremes halves toward zero")
    void computeMidpointOffsetMinutes_oddSecondsTruncate() {
        // 90 minutes and 1 second apart: half is 2700 seconds (45 min), midpoint 12:45:00 -> +45.
        List<TideExtremeEntity> extremes = List.of(
                high(EVENT, "4.000"), low(EVENT.plusMinutes(90).plusSeconds(1), "0.300"));

        assertThat(TideClassifier.computeMidpointOffsetMinutes(extremes, EVENT)).isEqualTo(45L);
    }

    @Test
    @DisplayName("isMidPointAligned: inside the window is true, outside is false, no pair is false")
    void isMidPointAligned_branches() {
        List<TideExtremeEntity> extremes = List.of(
                high(EVENT.minusMinutes(150), "4.000"), low(EVENT.plusMinutes(210), "0.300"));
        // midpoint = EVENT + 30 minutes.

        assertThat(TideClassifier.isMidPointAligned(extremes, EVENT, 30)).isTrue();
        assertThat(TideClassifier.isMidPointAligned(extremes, EVENT, 29)).isFalse();
        assertThat(TideClassifier.isMidPointAligned(List.of(high(EVENT, "4.000")), EVENT, 600)).isFalse();
    }

    // ------------------------------------------------------------------ buildTideData

    @Test
    @DisplayName("buildTideData: every field of the snapshot, from a mixed sequence of extremes")
    void buildTideData_fullSnapshot() {
        List<TideExtremeEntity> extremes = List.of(
                high(EVENT.minusHours(5), "4.100"),
                low(EVENT.minusMinutes(10), "0.700"),
                high(EVENT.plusHours(7), "4.300"),
                low(EVENT.plusHours(13), "0.900"));

        TideData data = TideClassifier.buildTideData(extremes, EVENT, 60);

        assertThat(data).isEqualTo(new TideData(
                TideState.LOW,
                false,
                EVENT.plusHours(7), new BigDecimal("4.300"),
                EVENT.plusHours(13), new BigDecimal("0.900"),
                EVENT.minusHours(5),
                EVENT.minusMinutes(10)));
    }

    @Test
    @DisplayName("buildTideData: no extremes gives MID, not near the midpoint, and every next/nearest field null")
    void buildTideData_empty() {
        TideData data = TideClassifier.buildTideData(List.of(), EVENT, 60);

        assertThat(data).isEqualTo(new TideData(TideState.MID, false, null, null, null, null, null, null));
    }

    @Test
    @DisplayName("buildTideData: a near-midpoint MID event reports nearMidPoint true")
    void buildTideData_nearMidPoint() {
        List<TideExtremeEntity> extremes = List.of(
                high(EVENT.minusHours(3), "4.000"), low(EVENT.plusHours(3), "0.500"));

        TideData data = TideClassifier.buildTideData(extremes, EVENT, 60);

        assertThat(data).isEqualTo(new TideData(
                TideState.MID, true,
                null, null,
                EVENT.plusHours(3), new BigDecimal("0.500"),
                EVENT.minusHours(3), EVENT.plusHours(3)));
    }
}
