package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.service.InversionV2TestSupport.H;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Which level {@link InversionSummitWind#at} reads. Levels sit at 450, 680, 900, 1130 and 1600 m (975, 950, 925,
 * 900 and 850 hPa) unless a test says otherwise, over a valley floor of 100 m.
 */
class InversionSummitWindTest {

    private static final int H0 = 100;

    private static InversionProfile.Hour withWinds(Double... winds) {
        return H.at(7).winds(winds).build();
    }

    @Test
    @DisplayName("the level nearest the base height is read, and the larger of it and the next one up is the wind")
    void nearestLevelThenLargerOfTheTwo() {
        InversionSummitWind wind = InversionSummitWind.at(withWinds(1.0, 14.0, 5.0, 30.0, 30.0), 680.0, H0);

        assertThat(wind.metresPerSecond()).isEqualTo(14.0);
        assertThat(wind.levelHpa()).isEqualTo(950);
    }

    @Test
    @DisplayName("the level above the base wins when it is the larger")
    void nextLevelWins() {
        InversionSummitWind wind = InversionSummitWind.at(withWinds(1.0, 10.0, 13.0, 30.0, 30.0), 680.0, H0);

        assertThat(wind.metresPerSecond()).isEqualTo(13.0);
        assertThat(wind.levelHpa()).isEqualTo(925);
    }

    @Test
    @DisplayName("a tie between the two levels keeps the lower")
    void windTieKeepsTheLowerLevel() {
        InversionSummitWind wind = InversionSummitWind.at(withWinds(null, 12.0, 12.0, null, null), 680.0, H0);

        assertThat(wind.levelHpa()).isEqualTo(950);
    }

    @Test
    @DisplayName("a base height between two levels reads the nearer one")
    void nearerLevelByHeight() {
        InversionSummitWind wind = InversionSummitWind.at(withWinds(null, 4.0, 5.0, 6.0, 7.0), 700.0, H0);

        assertThat(wind.metresPerSecond()).isEqualTo(5.0);
        assertThat(wind.levelHpa()).isEqualTo(925);
    }

    @Test
    @DisplayName("a base height exactly between two levels reads the higher one")
    void heightTieGoesToTheHigherLevel() {
        // 790 is 110 m from 680 and 110 m from 900; the 900 m level (925 hPa) and the one above it are read.
        InversionSummitWind wind = InversionSummitWind.at(withWinds(null, 99.0, 5.0, 6.0, null), 790.0, H0);

        assertThat(wind.metresPerSecond()).isEqualTo(6.0);
        assertThat(wind.levelHpa()).isEqualTo(900);
    }

    @Test
    @DisplayName("the top level has no level above it and is read alone")
    void topLevelIsReadAlone() {
        InversionSummitWind wind = InversionSummitWind.at(withWinds(null, null, null, null, 9.0), 1600.0, H0);

        assertThat(wind.metresPerSecond()).isEqualTo(9.0);
        assertThat(wind.levelHpa()).isEqualTo(850);
    }

    @Test
    @DisplayName("a null wind at the base level is skipped and the level above is read")
    void nullBaseWindIsSkipped() {
        InversionSummitWind wind = InversionSummitWind.at(withWinds(null, null, 13.0, null, null), 680.0, H0);

        assertThat(wind.metresPerSecond()).isEqualTo(13.0);
        assertThat(wind.levelHpa()).isEqualTo(925);
    }

    @Test
    @DisplayName("a null wind at the level above is skipped and the base level is read")
    void nullNextWindIsSkipped() {
        InversionSummitWind wind = InversionSummitWind.at(withWinds(null, 13.0, null, null, null), 680.0, H0);

        assertThat(wind.metresPerSecond()).isEqualTo(13.0);
        assertThat(wind.levelHpa()).isEqualTo(950);
    }

    @Test
    @DisplayName("no wind at either level is no wind, whatever the other levels say")
    void noWindAtEitherLevel() {
        assertThat(InversionSummitWind.at(withWinds(30.0, null, null, 30.0, 30.0), 680.0, H0)).isNull();
    }

    @Test
    @DisplayName("no valid level is no wind")
    void noValidLevel() {
        InversionProfile.Hour high = H.at(7).winds(5.0, 5.0, 5.0, 5.0, 5.0).build();

        assertThat(InversionSummitWind.at(high, 680.0, 1700)).isNull();
    }

    @Test
    @DisplayName("a level with no height is not a level")
    void nullHeightIsNotALevel() {
        InversionProfile.Hour noHeights = H.at(7).heights(null, null, null, null, null)
                .winds(5.0, 5.0, 5.0, 5.0, 5.0).build();

        assertThat(InversionSummitWind.at(noHeights, 680.0, H0)).isNull();
    }

    @Test
    @DisplayName("a level exactly 50 m above the floor is valid; one 49 m above is not")
    void floorFilterBoundary() {
        InversionProfile.Hour hour = withWinds(7.0, null, null, null, null);

        assertThat(InversionSummitWind.at(hour, 450.0, 400).levelHpa()).isEqualTo(975);
        assertThat(InversionSummitWind.at(hour, 450.0, 401)).isNull();
    }

    @Test
    @DisplayName("levels given highest first are read in height order")
    void unsortedLevelsAreSorted() {
        InversionProfile.Hour reversed = H.at(7).heights(1600.0, 1130.0, 900.0, 680.0, 450.0)
                .winds(1.0, 2.0, 3.0, 14.0, 5.0).build();

        InversionSummitWind wind = InversionSummitWind.at(reversed, 680.0, H0);

        assertThat(wind.metresPerSecond()).isEqualTo(14.0);
        assertThat(wind.levelHpa()).isEqualTo(900);
    }
}
