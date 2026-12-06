package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.InversionProperties;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.InversionV2Result;
import com.gregochr.goldenhour.service.InversionV2TestSupport.H;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.math.BigDecimal;

import static com.gregochr.goldenhour.service.InversionV2TestSupport.EVENT;
import static com.gregochr.goldenhour.service.InversionV2TestSupport.profile;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins {@link InversionAugmentation}, one case per branch: eligibility, the old-only path, the v2 storage rules
 * (old score null, raise cap below, at and above 600 m, the cap switch, the {@code -} caps note) and the log lines.
 *
 * <p>The viewpoint cell scores 9 under the old calculator (a gap of 1.0, calm wind, 40% low cloud, a +3 reversal
 * at 925 hPa and a 100 m boundary layer); 5% low cloud vetoes it to 6; a missing dew point scores null.
 */
class InversionAugmentationTest {

    private static final int H0 = 100;

    private InversionProperties properties;
    private InversionAugmentation inversion;
    private ListAppender<ILoggingEvent> logs;
    private Logger logger;
    private Level originalLevel;

    @BeforeEach
    void setUp() {
        properties = new InversionProperties();
        inversion = new InversionAugmentation(properties);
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

    private static TestAtmosphericData cell() {
        return TestAtmosphericData.builder().locationName("Test Fell").solarEventTime(EVENT)
                .targetType(TargetType.SUNRISE).temperature(3.0).dewPoint(2.0)
                .windSpeed(new BigDecimal("1.0")).lowCloud(40).temperature925hPa(6.0)
                .boundaryLayerHeight(100).visibility(20000);
    }

    private static AtmosphericData withProfile(AtmosphericData base, InversionProfile profile) {
        return base.withInversionV2(InversionV2Result.ofProfile(profile));
    }

    private static InversionProfile shallowFog() {
        return profile(H0, H.at(7).t2(5.0).dew(4.8).vis(3000.0).temps(7.0, 6.0, 5.0, 4.0, 3.0));
    }

    private static InversionProfile deepSea() {
        return profile(H0, H.at(7).temps(6.0, 5.0, 9.0, 11.0, 10.0));
    }

    @Test
    @DisplayName("v2Enabled follows the switch both ways")
    void v2EnabledFollowsTheSwitch() {
        assertThat(inversion.v2Enabled()).isTrue();
        properties.getV2().setEnabled(false);
        assertThat(inversion.v2Enabled()).isFalse();
    }

    @Test
    @DisplayName("a null elevation, one under 200 m, or a site that does not overlook water is untouched")
    void ineligibleIsUntouched() {
        AtmosphericData base = withProfile(cell().build(), shallowFog());

        assertThat(inversion.score(base, null, true)).isSameAs(base);
        assertThat(inversion.score(base, 199, true)).isSameAs(base);
        assertThat(inversion.score(base, 500, false)).isSameAs(base);
        assertThat(logs.list).isEmpty();
    }

    @Test
    @DisplayName("exactly 200 m is eligible")
    void twoHundredIsEligible() {
        AtmosphericData result = inversion.score(cell().build(), 200, true);

        assertThat(result.inversionScore()).isEqualTo(9.0);
    }

    @Test
    @DisplayName("no profile: the old score is stored and logged at debug, with no v2 carrier")
    void noProfileStoresTheOldScore() {
        AtmosphericData result = inversion.score(cell().build(), 500, true);

        assertThat(result.inversionScore()).isEqualTo(9.0);
        assertThat(result.inversionV2()).isNull();
        assertThat(logs.list).filteredOn(e -> e.getLevel() == Level.DEBUG).singleElement()
                .satisfies(e -> assertThat(e.getFormattedMessage())
                        .isEqualTo("Inversion score for Test Fell: 9.0/10"));
    }

    @Test
    @DisplayName("no profile and no old score: the data is returned untouched")
    void noProfileAndNoOldScoreIsUntouched() {
        AtmosphericData base = cell().dewPoint(null).build();

        assertThat(inversion.score(base, 500, true)).isSameAs(base);
    }

    @Test
    @DisplayName("the switch off: the old score is stored and v2 is not computed")
    void switchOffStoresTheOldScore() {
        properties.getV2().setEnabled(false);

        AtmosphericData result = inversion.score(withProfile(cell().build(), deepSea()), 1000, true);

        assertThat(result.inversionScore()).isEqualTo(9.0);
        assertThat(result.inversionV2().v2Raw()).isNull();
    }

    @Test
    @DisplayName("old score null and v2 above 6: v2 is capped at 6 with a no-v1 note")
    void oldNullCapsAtSix() {
        AtmosphericData result = inversion.score(withProfile(cell().dewPoint(null).build(), deepSea()), 1000, true);

        assertThat(result.inversionScore()).isEqualTo(6.0);
        assertThat(result.inversionV2().v2Raw()).isEqualTo(10.0);
        assertThat(result.inversionV2().caps()).isEqualTo("no-v1(6)");
        assertThat(result.inversionV2().v2Drove()).isTrue();
    }

    @Test
    @DisplayName("old score null and v2 at 6: v2 is stored unchanged with no extra cap")
    void oldNullAtSixIsUnchanged() {
        AtmosphericData result = inversion.score(withProfile(cell().dewPoint(null).build(), deepSea()), 500, true);

        assertThat(result.inversionScore()).isEqualTo(6.0);
        assertThat(result.inversionV2().caps()).isEqualTo("inside(6)");
    }

    @Test
    @DisplayName("below 600 m v2 raises the old score by one point at most, noting the cap after v2's own")
    void raiseCapBelowSixHundred() {
        AtmosphericData result = inversion.score(withProfile(cell().lowCloud(5).build(), shallowFog()), 599, true);

        assertThat(result.inversionV2().v1Score()).isEqualTo(6.0);
        assertThat(result.inversionV2().v2Raw()).isEqualTo(8.0);
        assertThat(result.inversionScore()).isEqualTo(7.0);
        assertThat(result.inversionV2().stored()).isEqualTo(7.0);
        assertThat(result.inversionV2().caps()).isEqualTo("edge(8),raise(7)");
    }

    @Test
    @DisplayName("a raise cap on a v2 reading with no caps of its own is noted alone, without a leading dash")
    void raiseCapOnDashCaps() {
        InversionProfile clearAtLowSite = profile(H0,
                H.at(7).temps(6.0, 5.0, 9.0, 11.0, 10.0).heights(300.0, 400.0, 500.0, 1130.0, 1600.0));

        AtmosphericData result = inversion.score(withProfile(cell().lowCloud(5).build(), clearAtLowSite), 500, true);

        assertThat(result.inversionV2().v2Raw()).isEqualTo(10.0);
        assertThat(result.inversionScore()).isEqualTo(7.0);
        assertThat(result.inversionV2().caps()).isEqualTo("raise(7)");
    }

    @Test
    @DisplayName("at exactly 600 m the viewpoint is a summit: uncapped")
    void summitIsUncapped() {
        AtmosphericData result = inversion.score(withProfile(cell().lowCloud(5).build(), shallowFog()), 600, true);

        assertThat(result.inversionScore()).isEqualTo(8.0);
        assertThat(result.inversionV2().caps()).isEqualTo("edge(8)");
    }

    @Test
    @DisplayName("the raise-cap switch off: a low site is stored at v2's value")
    void raiseCapSwitchOff() {
        properties.getV2().setRaiseCapEnabled(false);

        AtmosphericData result = inversion.score(withProfile(cell().lowCloud(5).build(), shallowFog()), 450, true);

        assertThat(result.inversionScore()).isEqualTo(8.0);
        assertThat(result.inversionV2().caps()).isEqualTo("edge(8)");
    }

    @Test
    @DisplayName("v2 exactly one above the old score is not raised and not capped")
    void raiseOfExactlyOneIsNotCapped() {
        InversionProfile sevenProfile = profile(H0,
                H.at(7).t2(5.0).dew(3.8).low(10).vis(3000.0).temps(7.0, 6.0, 5.0, 4.0, 3.0));

        AtmosphericData result = inversion.score(withProfile(cell().lowCloud(5).build(), sevenProfile), 450, true);

        assertThat(result.inversionV2().v2Raw()).isEqualTo(7.0);
        assertThat(result.inversionScore()).isEqualTo(7.0);
        assertThat(result.inversionV2().caps()).isEqualTo("edge(8)");
    }

    @Test
    @DisplayName("v2 below the old score lowers it freely")
    void v2LowersFreely() {
        AtmosphericData result = inversion.score(withProfile(cell().build(), deepSea()), 500, true);

        assertThat(result.inversionScore()).isEqualTo(6.0);
        assertThat(result.inversionV2().v1Score()).isEqualTo(9.0);
    }

    @Test
    @DisplayName("v2 cannot score for want of a dew point: the old score is stored with the carrier kept")
    void v2NullFallsBackToOld() {
        AtmosphericData base = withProfile(cell().build(),
                profile(H0, H.at(7).dew(null).temps(6.0, 5.0, 9.0, 11.0, 10.0)));

        AtmosphericData result = inversion.score(base, 1000, true);

        assertThat(result.inversionScore()).isEqualTo(9.0);
        assertThat(result.inversionV2().v2Drove()).isFalse();
    }

    @Test
    @DisplayName("a v2 slot logs one INFO line in the documented format")
    void v2LogsOneInfoLine() {
        inversion.score(withProfile(cell().lowCloud(5).build(), shallowFog()), 450, true);

        assertThat(logs.list).filteredOn(e -> e.getLevel() == Level.INFO).singleElement()
                .satisfies(e -> assertThat(e.getFormattedMessage()).isEqualTo(
                        "[INVERSION v2] Test Fell 2025-10-15 SUNRISE old=6 new=7 regime=SURFACE_BASED "
                        + "base=100 top=450 strength=2.0 viewpoint=450 valley=100 caps=edge(8),raise(7) "
                        + "night=- optionB=false wind=-@-"));
    }

    @Test
    @DisplayName("no pressure-level temperature at all warns once with the marginal ceiling")
    void missingVerticalProfileWarns() {
        inversion.score(cell().temperature925hPa(null).temperature850hPa(null).build(), 500, true);

        assertThat(logs.list).filteredOn(e -> e.getLevel() == Level.WARN).singleElement()
                .satisfies(e -> assertThat(e.getFormattedMessage()).isEqualTo(
                        "No pressure-level temperature for inversion-eligible location Test Fell — "
                        + "inversion score capped at 8.0 (STRONG needs a measured reversal)"));
    }

    @Test
    @DisplayName("a 850 hPa temperature alone, or a 925 hPa one alone, does not warn")
    void eitherLevelSuppressesTheWarning() {
        inversion.score(cell().temperature925hPa(null).temperature850hPa(2.0).build(), 500, true);
        inversion.score(cell().build(), 500, true);

        assertThat(logs.list).filteredOn(e -> e.getLevel() == Level.WARN).isEmpty();
    }
}
