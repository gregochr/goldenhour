package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.service.TideDayExtremes.DayTides;
import com.gregochr.goldenhour.service.TideDayExtremes.Point;
import com.gregochr.goldenhour.service.TideSolarAlignment.DayGeometry;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for {@link TideSolarAlignment}. Every figure is minutes past local midnight and
 * every expected string is written out by hand, never derived from the code under test. The fixture
 * day has sunrise at 490 (08:10) and sunset at 990 (16:30).
 */
class TideSolarAlignmentTest {

    private static final int SUNRISE = 490;
    private static final int SUNSET = 990;

    private static Point high(int minutes) {
        return new Point(TideExtremeType.HIGH, minutes, 4.0);
    }

    private static Point low(int minutes) {
        return new Point(TideExtremeType.LOW, minutes, 0.5);
    }

    // ── signedGap ─────────────────────────────────────────────────────────────

    @Test
    @DisplayName("signedGap measures a water just after sunrise to sunrise, positive")
    void signedGap_afterSunrise_isPositiveFromSunrise() {
        assertThat(TideSolarAlignment.signedGap(500, SUNRISE, SUNSET)).isEqualTo(10L);
    }

    @Test
    @DisplayName("signedGap measures a water before sunset to sunset, negative")
    void signedGap_beforeSunset_isNegativeFromSunset() {
        assertThat(TideSolarAlignment.signedGap(900, SUNRISE, SUNSET)).isEqualTo(-90L);
    }

    @Test
    @DisplayName("signedGap on an exact midpoint measures to sunrise")
    void signedGap_equidistant_measuresToSunrise() {
        assertThat(TideSolarAlignment.signedGap(740, SUNRISE, SUNSET)).isEqualTo(250L);
    }

    @Test
    @DisplayName("signedGap one minute past the midpoint measures to sunset")
    void signedGap_oneMinutePastMidpoint_measuresToSunset() {
        assertThat(TideSolarAlignment.signedGap(741, SUNRISE, SUNSET)).isEqualTo(-249L);
    }

    @Test
    @DisplayName("signedGap does not wrap midnight: 23:50 is 440 minutes after sunset")
    void signedGap_lateNight_doesNotWrapMidnight() {
        assertThat(TideSolarAlignment.signedGap(1430, SUNRISE, SUNSET)).isEqualTo(440L);
    }

    @Test
    @DisplayName("signedGap just after midnight is 480 minutes before sunrise")
    void signedGap_justAfterMidnight_doesNotWrapMidnight() {
        assertThat(TideSolarAlignment.signedGap(10, SUNRISE, SUNSET)).isEqualTo(-480L);
    }

    // ── solarWord ─────────────────────────────────────────────────────────────

    @Test
    @DisplayName("solarWord names sunrise for a water nearer sunrise")
    void solarWord_nearerSunrise_isSunrise() {
        assertThat(TideSolarAlignment.solarWord(100, SUNRISE, SUNSET)).isEqualTo("sunrise");
    }

    @Test
    @DisplayName("solarWord names sunrise on an exact midpoint")
    void solarWord_equidistant_isSunrise() {
        assertThat(TideSolarAlignment.solarWord(740, SUNRISE, SUNSET)).isEqualTo("sunrise");
    }

    @Test
    @DisplayName("solarWord names sunset one minute past the midpoint")
    void solarWord_oneMinutePastMidpoint_isSunset() {
        assertThat(TideSolarAlignment.solarWord(741, SUNRISE, SUNSET)).isEqualTo("sunset");
    }

    // ── withinWindow ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("withinWindow of no point is null")
    void withinWindow_nullPoint_isNull() {
        assertThat(TideSolarAlignment.withinWindow(null, SUNRISE, SUNSET)).isNull();
    }

    @Test
    @DisplayName("withinWindow keeps a water exactly 60 minutes after sunrise")
    void withinWindow_sixtyMinutesAfter_isKept() {
        Point point = high(550);

        assertThat(TideSolarAlignment.withinWindow(point, SUNRISE, SUNSET)).isSameAs(point);
    }

    @Test
    @DisplayName("withinWindow drops a water 61 minutes after sunrise")
    void withinWindow_sixtyOneMinutesAfter_isNull() {
        assertThat(TideSolarAlignment.withinWindow(high(551), SUNRISE, SUNSET)).isNull();
    }

    @Test
    @DisplayName("withinWindow keeps a water exactly 60 minutes before sunrise")
    void withinWindow_sixtyMinutesBefore_isKept() {
        Point point = low(430);

        assertThat(TideSolarAlignment.withinWindow(point, SUNRISE, SUNSET)).isSameAs(point);
    }

    @Test
    @DisplayName("withinWindow drops a water 61 minutes before sunrise")
    void withinWindow_sixtyOneMinutesBefore_isNull() {
        assertThat(TideSolarAlignment.withinWindow(low(429), SUNRISE, SUNSET)).isNull();
    }

    @Test
    @DisplayName("withinWindow measures to sunset too: 60 minutes after is kept, 61 is not")
    void withinWindow_aroundSunset_usesSunset() {
        Point kept = high(1050);

        assertThat(TideSolarAlignment.withinWindow(kept, SUNRISE, SUNSET)).isSameAs(kept);
        assertThat(TideSolarAlignment.withinWindow(high(1051), SUNRISE, SUNSET)).isNull();
    }

    // ── nearestSolar ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("nearestSolar of a day with no extremes is null")
    void nearestSolar_noPoints_isNull() {
        assertThat(TideSolarAlignment.nearestSolar(List.of(), SUNRISE, SUNSET)).isNull();
    }

    @Test
    @DisplayName("nearestSolar is blind to type: a low 5 minutes out beats a high 10 minutes out")
    void nearestSolar_isTypeBlind() {
        Point nearer = low(495);

        assertThat(TideSolarAlignment.nearestSolar(List.of(nearer, high(500)), SUNRISE, SUNSET))
                .isSameAs(nearer);
    }

    @Test
    @DisplayName("nearestSolar breaks a tie toward the earlier water")
    void nearestSolar_tie_keepsEarlierWater() {
        Point earlier = high(430);

        assertThat(TideSolarAlignment.nearestSolar(List.of(earlier, low(550)), SUNRISE, SUNSET))
                .isSameAs(earlier);
    }

    @Test
    @DisplayName("nearestSolar measures to the nearer of the two events")
    void nearestSolar_usesNearerEvent() {
        Point nearSunset = low(1000);

        assertThat(TideSolarAlignment.nearestSolar(List.of(high(300), nearSunset), SUNRISE, SUNSET))
                .isSameAs(nearSunset);
    }

    // ── geometry and waterInTheLight ──────────────────────────────────────────

    @Test
    @DisplayName("geometry carries the solar times and names a water inside the window as in the light")
    void geometry_waterInWindow_isNearestAndInLight() {
        Point near = high(500);

        DayGeometry geo = TideSolarAlignment.geometry(List.of(near, low(700)), SUNRISE, SUNSET);

        assertThat(geo.sunriseMinutes()).isEqualTo(490);
        assertThat(geo.sunsetMinutes()).isEqualTo(990);
        assertThat(geo.nearest()).isSameAs(near);
        assertThat(geo.inLight()).isSameAs(near);
    }

    @Test
    @DisplayName("geometry keeps the nearest water but leaves inLight null when it is outside the window")
    void geometry_waterOutsideWindow_hasNoInLight() {
        Point far = low(700);

        DayGeometry geo = TideSolarAlignment.geometry(List.of(far), SUNRISE, SUNSET);

        assertThat(geo.nearest()).isSameAs(far);
        assertThat(geo.inLight()).isNull();
    }

    @Test
    @DisplayName("geometry of a day with no extremes has neither a nearest nor an in-light water")
    void geometry_noPoints_hasNeitherWater() {
        DayGeometry geo = TideSolarAlignment.geometry(List.of(), SUNRISE, SUNSET);

        assertThat(geo.nearest()).isNull();
        assertThat(geo.inLight()).isNull();
    }

    @Test
    @DisplayName("waterInTheLight returns the nearest water when it is inside the window")
    void waterInTheLight_inWindow_isReturned() {
        Point near = low(520);
        DayTides day = new DayTides(List.of(near, high(900)), 4.0, 0.5);

        assertThat(TideSolarAlignment.waterInTheLight(day, SUNRISE, SUNSET)).isSameAs(near);
    }

    @Test
    @DisplayName("waterInTheLight is null when the nearest water is outside the window")
    void waterInTheLight_outsideWindow_isNull() {
        DayTides day = new DayTides(List.of(low(700)), 4.0, 0.5);

        assertThat(TideSolarAlignment.waterInTheLight(day, SUNRISE, SUNSET)).isNull();
    }

    // ── phraseFor ─────────────────────────────────────────────────────────────

    @Test
    @DisplayName("phraseFor no water in the light is null")
    void phraseFor_noWater_isNull() {
        assertThat(TideSolarAlignment.phraseFor(null)).isNull();
    }

    @Test
    @DisplayName("phraseFor a high water is the submerged-foreshore line")
    void phraseFor_highWater_isSubmergedLine() {
        assertThat(TideSolarAlignment.phraseFor(high(500)))
                .isEqualTo("causeways & foreshore submerged — shoot reflections");
    }

    @Test
    @DisplayName("phraseFor a low water is the bared-foreground line")
    void phraseFor_lowWater_isBaredLine() {
        assertThat(TideSolarAlignment.phraseFor(low(500)))
                .isEqualTo("low water bares the foreground");
    }

    // ── verdict ───────────────────────────────────────────────────────────────

    @Test
    @DisplayName("verdict with no water on a peak day is just 'peak range'")
    void verdict_noWaterPeak_isPeakRange() {
        assertThat(TideSolarAlignment.verdict(null, SUNRISE, SUNSET, false, true))
                .isEqualTo("peak range");
    }

    @Test
    @DisplayName("verdict with no water on an ordinary day denies an alignment")
    void verdict_noWaterOrdinary_isNoClearAlignment() {
        assertThat(TideSolarAlignment.verdict(null, SUNRISE, SUNSET, false, false))
                .isEqualTo("no clear tide/sun alignment");
    }

    @Test
    @DisplayName("verdict on a peak day leads with the range and drops the clock time")
    void verdict_peakDay_leadsWithRange() {
        assertThat(TideSolarAlignment.verdict(high(524), SUNRISE, SUNSET, true, true))
                .isEqualTo("peak range · HW 34m after sunrise");
    }

    @Test
    @DisplayName("verdict on an aligned day states the clock time and the exact gap")
    void verdict_alignedDay_statesClockAndGap() {
        assertThat(TideSolarAlignment.verdict(high(524), SUNRISE, SUNSET, true, false))
                .isEqualTo("HW 08:44 · 34m after sunrise");
    }

    @Test
    @DisplayName("verdict on an aligned low water says LW with its own clock time")
    void verdict_alignedLowWater_saysLw() {
        assertThat(TideSolarAlignment.verdict(low(960), SUNRISE, SUNSET, true, false))
                .isEqualTo("LW 16:00 · 30m before sunset");
    }

    @Test
    @DisplayName("verdict on an unaligned day places the water in words and measures it anyway")
    void verdict_unalignedDay_usesTimeOfDayWords() {
        assertThat(TideSolarAlignment.verdict(low(150), SUNRISE, SUNSET, false, false))
                .isEqualTo("LW overnight · 5h40 before sunrise");
    }

    @Test
    @DisplayName("verdict on a water landing on the event says 'at sunrise'")
    void verdict_waterOnTheEvent_saysAtEvent() {
        assertThat(TideSolarAlignment.verdict(high(493), SUNRISE, SUNSET, true, false))
                .isEqualTo("HW 08:13 · at sunrise");
    }

    // ── timeOfDay ─────────────────────────────────────────────────────────────

    @Test
    @DisplayName("timeOfDay names every band at both of its edges")
    void timeOfDay_bandEdges() {
        assertThat(TideSolarAlignment.timeOfDay(0)).isEqualTo("overnight");
        assertThat(TideSolarAlignment.timeOfDay(299)).isEqualTo("overnight");
        assertThat(TideSolarAlignment.timeOfDay(300)).isEqualTo("early morning");
        assertThat(TideSolarAlignment.timeOfDay(479)).isEqualTo("early morning");
        assertThat(TideSolarAlignment.timeOfDay(480)).isEqualTo("mid-morning");
        assertThat(TideSolarAlignment.timeOfDay(659)).isEqualTo("mid-morning");
        assertThat(TideSolarAlignment.timeOfDay(660)).isEqualTo("midday");
        assertThat(TideSolarAlignment.timeOfDay(839)).isEqualTo("midday");
        assertThat(TideSolarAlignment.timeOfDay(840)).isEqualTo("afternoon");
        assertThat(TideSolarAlignment.timeOfDay(1019)).isEqualTo("afternoon");
        assertThat(TideSolarAlignment.timeOfDay(1020)).isEqualTo("early evening");
        assertThat(TideSolarAlignment.timeOfDay(1199)).isEqualTo("early evening");
        assertThat(TideSolarAlignment.timeOfDay(1200)).isEqualTo("late evening");
        assertThat(TideSolarAlignment.timeOfDay(1379)).isEqualTo("late evening");
        assertThat(TideSolarAlignment.timeOfDay(1380)).isEqualTo("overnight");
        assertThat(TideSolarAlignment.timeOfDay(1439)).isEqualTo("overnight");
    }

    // ── highWaterAt ───────────────────────────────────────────────────────────

    @Test
    @DisplayName("highWaterAt a day with no extremes is null")
    void highWaterAt_noPoints_isNull() {
        assertThat(TideSolarAlignment.highWaterAt(List.of(), SUNRISE)).isNull();
    }

    @Test
    @DisplayName("highWaterAt a day with only low waters is null")
    void highWaterAt_onlyLowWaters_isNull() {
        assertThat(TideSolarAlignment.highWaterAt(List.of(low(480), low(900)), SUNRISE)).isNull();
    }

    @Test
    @DisplayName("highWaterAt picks the nearer of two high waters and measures its gap")
    void highWaterAt_twoHighs_picksNearer() {
        TideRunBuilder.EventWater water = TideSolarAlignment.highWaterAt(
                List.of(high(400), high(520)), SUNRISE);

        assertThat(water).isEqualTo(new TideRunBuilder.EventWater(520, 30L, true));
    }

    @Test
    @DisplayName("highWaterAt ignores a low water that is nearer the event")
    void highWaterAt_ignoresNearerLowWater() {
        TideRunBuilder.EventWater water = TideSolarAlignment.highWaterAt(
                List.of(low(491), high(700)), SUNRISE);

        assertThat(water).isEqualTo(new TideRunBuilder.EventWater(700, 210L, false));
    }

    @Test
    @DisplayName("highWaterAt breaks a tie toward the earlier water")
    void highWaterAt_tie_keepsEarlier() {
        TideRunBuilder.EventWater water = TideSolarAlignment.highWaterAt(
                List.of(high(460), high(520)), SUNRISE);

        assertThat(water).isEqualTo(new TideRunBuilder.EventWater(460, -30L, true));
    }

    @Test
    @DisplayName("highWaterAt is aligned at exactly 60 minutes and not at 61")
    void highWaterAt_alignedBoundary() {
        assertThat(TideSolarAlignment.highWaterAt(List.of(high(550)), SUNRISE))
                .isEqualTo(new TideRunBuilder.EventWater(550, 60L, true));
        assertThat(TideSolarAlignment.highWaterAt(List.of(high(551)), SUNRISE))
                .isEqualTo(new TideRunBuilder.EventWater(551, 61L, false));
        assertThat(TideSolarAlignment.highWaterAt(List.of(high(430)), SUNRISE))
                .isEqualTo(new TideRunBuilder.EventWater(430, -60L, true));
        assertThat(TideSolarAlignment.highWaterAt(List.of(high(429)), SUNRISE))
                .isEqualTo(new TideRunBuilder.EventWater(429, -61L, false));
    }
}
