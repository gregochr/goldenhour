package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.InversionRegime;
import com.gregochr.goldenhour.service.InversionLayerFinder.Layer;
import com.gregochr.goldenhour.service.InversionLayerFinder.Point;
import com.gregochr.goldenhour.service.InversionLayerFinder.Scan;
import com.gregochr.goldenhour.service.InversionV2TestSupport.H;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;

import static com.gregochr.goldenhour.service.InversionV2TestSupport.profile;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * The layer walk behind {@link InversionScoreCalculatorV2}, one branch per case. Levels sit at 450, 680, 900,
 * 1130 and 1600 m (975, 950, 925, 900 and 850 hPa) unless a test says otherwise.
 */
class InversionLayerFinderTest {

    private static final int H0 = 100;

    private static InversionProfile.Hour hour(int hourOfDay, Double t2, Double... temps) {
        return H.at(hourOfDay).t2(t2).temps(temps).build();
    }

    private static Point pt(double height, double temperature) {
        return new Point(height, temperature);
    }

    @Nested
    @DisplayName("points: the valley floor then the valid levels, lowest first")
    class Points {

        @Test
        @DisplayName("the floor comes first, then each level with a temperature and a height")
        void floorThenLevels() {
            List<Point> points = InversionLayerFinder.points(hour(7, 5.0, 6.0, 7.0, null, 8.0, 9.0), H0);

            assertThat(points).containsExactly(pt(100, 5.0), pt(450, 6.0), pt(680, 7.0), pt(1130, 8.0),
                    pt(1600, 9.0));
        }

        @Test
        @DisplayName("levels listed highest first are sorted lowest first")
        void unsortedLevelsAreSorted() {
            InversionProfile.Hour reversed = H.at(7).t2(5.0).temps(6.0, 7.0, 8.0, 9.0, 10.0)
                    .heights(1600.0, 1130.0, 900.0, 680.0, 450.0).build();

            assertThat(InversionLayerFinder.points(reversed, H0))
                    .containsExactly(pt(100, 5.0), pt(450, 10.0), pt(680, 9.0), pt(900, 8.0), pt(1130, 7.0),
                            pt(1600, 6.0));
        }

        @Test
        @DisplayName("a level exactly 50 m above the floor counts")
        void levelAtFiftyMetresCounts() {
            assertThat(InversionLayerFinder.points(hour(7, 5.0, 6.0, null, null, null, null), 400))
                    .containsExactly(pt(400, 5.0), pt(450, 6.0));
        }

        @Test
        @DisplayName("a level 49 m above the floor is under the ground and is dropped")
        void levelUnderFiftyMetresIsDropped() {
            assertThat(InversionLayerFinder.points(hour(7, 5.0, 6.0, null, null, null, null), 401))
                    .containsExactly(pt(401, 5.0));
        }

        @Test
        @DisplayName("a level with no height is dropped")
        void nullHeightIsDropped() {
            InversionProfile.Hour noHeight = H.at(7).t2(5.0).temps(6.0, 7.0, null, null, null)
                    .heights(null, 680.0, null, null, null).build();

            assertThat(InversionLayerFinder.points(noHeight, H0)).containsExactly(pt(100, 5.0), pt(680, 7.0));
        }
    }

    @Nested
    @DisplayName("topOfRun: where a strictly rising run ends")
    class TopOfRun {

        private final List<Point> points = List.of(pt(100, 5.0), pt(450, 6.0), pt(680, 7.0), pt(900, 7.0),
                pt(1130, 8.0));

        @Test
        @DisplayName("the run continues while each point is strictly warmer")
        void runContinues() {
            assertThat(InversionLayerFinder.topOfRun(points, 1)).isEqualTo(2);
        }

        @Test
        @DisplayName("an equal temperature ends the run")
        void equalEndsTheRun() {
            assertThat(InversionLayerFinder.topOfRun(points, 2)).isEqualTo(2);
        }

        @Test
        @DisplayName("a run that reaches the last point stops there")
        void runStopsAtTheLastPoint() {
            assertThat(InversionLayerFinder.topOfRun(points, 4)).isEqualTo(4);
        }

        @Test
        @DisplayName("a run is not extended past a fall")
        void fallEndsTheRun() {
            List<Point> falling = List.of(pt(100, 5.0), pt(450, 6.0), pt(680, 5.5));

            assertThat(InversionLayerFinder.topOfRun(falling, 1)).isEqualTo(1);
        }
    }

    @Nested
    @DisplayName("segment: the regime, base, top, strength and next level of one run")
    class Segment {

        private final InversionProfile.Hour any = hour(7, 5.0, null, null, null, null, null);
        private final List<Point> points = List.of(pt(100, 5.0), pt(450, 7.0), pt(680, 9.0), pt(900, 8.0),
                pt(1130, 8.5));

        @Test
        @DisplayName("floor to the first level is surface-based with base at the floor and next = the first level")
        void surfaceBased() {
            Layer layer = InversionLayerFinder.segment(any, points, 0, 1);

            assertThat(layer.regime()).isEqualTo(InversionRegime.SURFACE_BASED);
            assertThat(layer.base()).isEqualTo(pt(100, 5.0));
            assertThat(layer.top()).isEqualTo(pt(450, 7.0));
            assertThat(layer.strength()).isEqualTo(2.0);
            assertThat(layer.nextLevelHeight()).isEqualTo(450.0);
            assertThat(layer.hour()).isSameAs(any);
        }

        @Test
        @DisplayName("floor past the first level is elevated with base at the first level")
        void floorRunPastTheFirstLevel() {
            Layer layer = InversionLayerFinder.segment(any, points, 0, 2);

            assertThat(layer.regime()).isEqualTo(InversionRegime.ELEVATED);
            assertThat(layer.base()).isEqualTo(pt(450, 7.0));
            assertThat(layer.top()).isEqualTo(pt(680, 9.0));
            assertThat(layer.strength()).isEqualTo(2.0);
            assertThat(layer.nextLevelHeight()).isEqualTo(680.0);
        }

        @Test
        @DisplayName("a run that starts higher up is elevated with base at its own start")
        void runFromAboveTheFloor() {
            Layer layer = InversionLayerFinder.segment(any, points, 3, 4);

            assertThat(layer.regime()).isEqualTo(InversionRegime.ELEVATED);
            assertThat(layer.base()).isEqualTo(pt(900, 8.0));
            assertThat(layer.top()).isEqualTo(pt(1130, 8.5));
            assertThat(layer.strength()).isEqualTo(0.5);
            assertThat(layer.nextLevelHeight()).isEqualTo(1130.0);
        }

        @Test
        @DisplayName("a base on the last point has no next level (defensive: the walk cannot produce it)")
        void noNextLevel() {
            Layer layer = InversionLayerFinder.segment(any, List.of(pt(100, 5.0), pt(450, 7.0)), 1, 1);

            assertThat(layer.nextLevelHeight()).isNull();
        }

        @Test
        @DisplayName("strength is rounded to the nearest 0.1 degC")
        void strengthIsRounded() {
            Layer up = InversionLayerFinder.segment(any, List.of(pt(100, 5.0), pt(450, 7.04)), 0, 1);
            Layer upper = InversionLayerFinder.segment(any, List.of(pt(100, 5.0), pt(450, 7.06)), 0, 1);

            assertThat(up.strength()).isEqualTo(2.0);
            assertThat(upper.strength()).isEqualTo(2.1);
        }

        @Test
        @DisplayName("a difference of exactly 0.25 degC rounds half up to 0.3")
        void exactHalfRoundsUp() {
            Layer layer = InversionLayerFinder.segment(any, List.of(pt(100, 5.0), pt(450, 5.25)), 0, 1);

            assertThat(layer.strength()).isEqualTo(0.3);
        }
    }

    @Nested
    @DisplayName("walk: one hour from the floor upward")
    class Walk {

        @Test
        @DisplayName("an hour with no 2 m temperature has no walk")
        void noSurfaceTemperature() {
            assertThat(InversionLayerFinder.walk(hour(7, null, 6.0, 7.0, 8.0, 9.0, 10.0), H0)).isNull();
        }

        @Test
        @DisplayName("an hour with no valid level has no walk")
        void noValidLevel() {
            assertThat(InversionLayerFinder.walk(hour(7, 5.0, null, null, null, null, null), H0)).isNull();
        }

        @Test
        @DisplayName("a profile that only falls is a layer of regime NONE with strength 0 and no base or top")
        void onlyFalls() {
            Layer layer = InversionLayerFinder.walk(hour(7, 9.0, 8.0, 7.0, 6.0, 5.0, 4.0), H0);

            assertThat(layer.regime()).isEqualTo(InversionRegime.NONE);
            assertThat(layer.strength()).isEqualTo(0.0);
            assertThat(layer.base()).isNull();
            assertThat(layer.top()).isNull();
            assertThat(layer.nextLevelHeight()).isNull();
        }

        @Test
        @DisplayName("a rise of 0.2 degC is below the minimum and is NONE")
        void riseBelowTheMinimum() {
            assertThat(InversionLayerFinder.walk(hour(7, 5.0, 5.2, null, null, null, null), H0).regime())
                    .isEqualTo(InversionRegime.NONE);
        }

        @Test
        @DisplayName("a rise of exactly 0.3 degC is a surface-based layer")
        void riseAtTheMinimum() {
            Layer layer = InversionLayerFinder.walk(hour(7, 5.0, 5.3, null, null, null, null), H0);

            assertThat(layer.regime()).isEqualTo(InversionRegime.SURFACE_BASED);
            assertThat(layer.strength()).isEqualTo(0.3);
        }

        @Test
        @DisplayName("an equal step is not a rise: floor 5, levels 5, 5, 7 puts the base at the 680 m level")
        void equalStepIsNotARise() {
            Layer layer = InversionLayerFinder.walk(hour(7, 5.0, 5.0, 5.0, 7.0, null, null), H0);

            assertThat(layer.regime()).isEqualTo(InversionRegime.ELEVATED);
            assertThat(layer.base()).isEqualTo(pt(680, 5.0));
            assertThat(layer.top()).isEqualTo(pt(900, 7.0));
            assertThat(layer.strength()).isEqualTo(2.0);
        }

        @Test
        @DisplayName("a rise of exactly 0.25 degC counts as a layer of 0.3 (half up, not half even)")
        void quarterDegreeRiseIsALayer() {
            Layer layer = InversionLayerFinder.walk(hour(7, 5.0, 5.25, null, null, null, null), H0);

            assertThat(layer.regime()).isEqualTo(InversionRegime.SURFACE_BASED);
            assertThat(layer.strength()).isEqualTo(0.3);
        }

        @Test
        @DisplayName("two equal runs: the lower one is kept")
        void tieKeepsTheLowerRun() {
            Layer layer = InversionLayerFinder.walk(hour(7, 5.0, 4.0, 6.0, 5.0, 7.0, 6.0), H0);

            assertThat(layer.regime()).isEqualTo(InversionRegime.ELEVATED);
            assertThat(layer.base()).isEqualTo(pt(450, 4.0));
            assertThat(layer.top()).isEqualTo(pt(680, 6.0));
            assertThat(layer.strength()).isEqualTo(2.0);
        }

        @Test
        @DisplayName("a stronger higher run beats an earlier weaker one")
        void strongerRunWins() {
            Layer layer = InversionLayerFinder.walk(hour(7, 5.0, 4.0, 6.0, 5.0, 7.5, 6.0), H0);

            assertThat(layer.base()).isEqualTo(pt(900, 5.0));
            assertThat(layer.top()).isEqualTo(pt(1130, 7.5));
            assertThat(layer.strength()).isEqualTo(2.5);
        }

        @Test
        @DisplayName("a weaker later run that still qualifies does not displace the stronger earlier one")
        void weakerLaterRunIsIgnored() {
            Layer layer = InversionLayerFinder.walk(hour(7, 5.0, 4.0, 7.0, 6.0, 7.0, 6.0), H0);

            assertThat(layer.base()).isEqualTo(pt(450, 4.0));
            assertThat(layer.strength()).isEqualTo(3.0);
        }
    }

    @Nested
    @DisplayName("isBetter: strongest wins, a tie goes to the hour nearest the slot")
    class IsBetter {

        private final InversionProfile profile = profile(H0, H.at(7));

        private Layer layer(int hourOfDay, double strength) {
            return new Layer(H.at(hourOfDay).build(), InversionRegime.ELEVATED, pt(450, 5.0), pt(680, 7.0),
                    strength, null);
        }

        @Test
        @DisplayName("with no current layer any candidate is better")
        void noCurrent() {
            assertThat(InversionLayerFinder.isBetter(layer(5, 0.3), null, profile)).isTrue();
        }

        @Test
        @DisplayName("a stronger candidate is better")
        void stronger() {
            assertThat(InversionLayerFinder.isBetter(layer(5, 2.1), layer(7, 2.0), profile)).isTrue();
        }

        @Test
        @DisplayName("a weaker candidate is not better, however near the slot")
        void weaker() {
            assertThat(InversionLayerFinder.isBetter(layer(7, 1.9), layer(5, 2.0), profile)).isFalse();
        }

        @Test
        @DisplayName("an equal candidate nearer the slot is better")
        void tieNearer() {
            assertThat(InversionLayerFinder.isBetter(layer(6, 2.0), layer(5, 2.0), profile)).isTrue();
        }

        @Test
        @DisplayName("an equal candidate further from the slot is not better")
        void tieFurther() {
            assertThat(InversionLayerFinder.isBetter(layer(5, 2.0), layer(6, 2.0), profile)).isFalse();
        }

        @Test
        @DisplayName("an equal candidate the same distance from the slot (the other side) is not better")
        void tieSameDistance() {
            assertThat(InversionLayerFinder.isBetter(layer(8, 2.0), layer(6, 2.0), profile)).isFalse();
        }
    }

    @Nested
    @DisplayName("scan: every hour of the window")
    class ScanTests {

        @Test
        @DisplayName("no hour with a walk is not usable and has no best layer")
        void noUsableHour() {
            Scan scan = InversionLayerFinder.scan(profile(H0, H.at(6).temps(null, null, null, null, null),
                    H.at(7).t2(null).temps(6.0, 7.0, 8.0, 9.0, 10.0)), H0);

            assertThat(scan.usable()).isFalse();
            assertThat(scan.best()).isNull();
        }

        @Test
        @DisplayName("hours that only fall are usable but have no best layer")
        void usableWithoutALayer() {
            Scan scan = InversionLayerFinder.scan(
                    profile(H0, H.at(7).t2(9.0).temps(8.0, 7.0, 6.0, 5.0, 4.0)), H0);

            assertThat(scan.usable()).isTrue();
            assertThat(scan.best()).isNull();
        }

        @Test
        @DisplayName("the strongest layer across the hours is the best, whatever the hour")
        void strongestAcrossHours() {
            Scan scan = InversionLayerFinder.scan(profile(H0,
                    H.at(4).t2(5.0).temps(4.0, 6.0, 5.0, 5.0, 5.0),
                    H.at(5).t2(5.0).temps(4.0, 7.0, 5.0, 5.0, 5.0),
                    H.at(7).t2(5.0).temps(4.0, 5.0, 5.0, 5.0, 5.0)), H0);

            assertThat(scan.usable()).isTrue();
            assertThat(scan.best().strength()).isEqualTo(3.0);
            assertThat(scan.best().hour().time()).isEqualTo(LocalDateTime.of(2025, 10, 15, 5, 0));
        }

        @Test
        @DisplayName("equal layers: the hour nearest the slot is the best")
        void tieGoesToTheNearestHour() {
            Scan scan = InversionLayerFinder.scan(profile(H0,
                    H.at(4).t2(5.0).temps(4.0, 6.0, 5.0, 5.0, 5.0),
                    H.at(6).t2(5.0).temps(4.0, 6.0, 5.0, 5.0, 5.0)), H0);

            assertThat(scan.best().hour().time()).isEqualTo(LocalDateTime.of(2025, 10, 15, 6, 0));
        }
    }
}
