package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.CoastalMistProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CoastalMistBand;
import com.gregochr.goldenhour.model.MistPotential;
import com.gregochr.goldenhour.model.MistTrend;
import com.gregochr.goldenhour.model.MistTrend.MistSlot;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/**
 * Pins {@link MistAugmentation}: the valley mist gate and score, and the coastal mist switch, applicability and
 * log levels, one case per branch.
 */
class MistAugmentationTest {

    private static final LocalDate DATE = LocalDate.of(2026, 11, 2);

    private CoastalMistProperties properties;
    private MistAugmentation mist;
    private ListAppender<ILoggingEvent> logs;
    private Logger logger;
    private Level originalLevel;

    @BeforeEach
    void setUp() {
        properties = new CoastalMistProperties();
        mist = new MistAugmentation(properties);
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

    /** Clear, calm, saturated and flat: a valley mist score of exactly 7.5 (LIKELY). */
    private static AtmosphericData idealValley() {
        List<MistSlot> slots = new ArrayList<>();
        for (int offset = -3; offset <= 2; offset++) {
            slots.add(new MistSlot(offset, 20000, 4.5, 5.0, 0, 1.0));
        }
        return TestAtmosphericData.builder().locationName("Brathay").targetType(TargetType.SUNRISE)
                .visibility(20000).mistTrend(new MistTrend(slots)).build();
    }

    private static LocationEntity location(boolean tidal, boolean mistProne) {
        return LocationEntity.builder().name("Boulmer")
                .tideType(tidal ? Set.of(TideType.HIGH) : Set.of()).mistProne(mistProne).build();
    }

    private static AtmosphericData lightMist() {
        return TestAtmosphericData.builder().locationName("Boulmer").targetType(TargetType.SUNRISE)
                .visibility(7_200).temperature(5.0).dewPoint(4.2).lowCloud(30).build();
    }

    // ------------------------------------------------------------------ valley mist

    @Test
    @DisplayName("a site not flagged mist_prone is returned untouched and never scored")
    void unflaggedSiteIsUntouched() {
        AtmosphericData base = idealValley();

        assertThat(mist.withValleyMist(base, false)).isSameAs(base);
        assertThat(logs.list).isEmpty();
    }

    @Test
    @DisplayName("a mist_prone site the calculator cannot score is returned untouched")
    void unscoredSiteIsUntouched() {
        AtmosphericData base = TestAtmosphericData.builder().targetType(TargetType.SUNRISE).build();

        assertThat(mist.withValleyMist(base, true)).isSameAs(base);
        assertThat(logs.list).isEmpty();
    }

    @Test
    @DisplayName("a scored mist_prone site carries the score and band and logs one debug line")
    void scoredSiteCarriesScoreAndBand() {
        AtmosphericData result = mist.withValleyMist(idealValley(), true);

        assertThat(result.mistScore()).isCloseTo(7.5, within(0.001));
        assertThat(result.mistPotential()).isEqualTo(MistPotential.LIKELY);
        assertThat(logs.list).singleElement().satisfies(e -> {
            assertThat(e.getLevel()).isEqualTo(Level.DEBUG);
            assertThat(e.getFormattedMessage()).startsWith("Valley mist score for Brathay: 7.5")
                    .endsWith("/10 (LIKELY)");
        });
    }

    // ------------------------------------------------------------------ coastal mist

    @Test
    @DisplayName("a coastal non-mist-prone site is banded LIGHT with the exact figures")
    void coastalSiteIsBanded() {
        AtmosphericData result = mist.withCoastalMist(lightMist(), location(true, false), DATE);

        assertThat(result.coastalMist().band()).isEqualTo(CoastalMistBand.LIGHT);
        assertThat(result.coastalMist().visibilityMetres()).isEqualTo(7_200);
        assertThat(result.coastalMist().gapC()).isEqualTo(0.8);
        assertThat(result.coastalMist().lowCloudPct()).isEqualTo(30);
    }

    @Test
    @DisplayName("the switch off returns the data untouched with no log line")
    void switchOffIsUntouched() {
        properties.setEnabled(false);
        AtmosphericData base = lightMist();

        assertThat(mist.withCoastalMist(base, location(true, false), DATE)).isSameAs(base);
        assertThat(logs.list).isEmpty();
    }

    @Test
    @DisplayName("an inland site, a mist_prone coastal site and a null location are returned untouched")
    void notApplicableIsUntouched() {
        AtmosphericData base = lightMist();

        assertThat(mist.withCoastalMist(base, location(false, false), DATE)).isSameAs(base);
        assertThat(mist.withCoastalMist(base, location(true, true), DATE)).isSameAs(base);
        assertThat(mist.withCoastalMist(base, null, DATE)).isSameAs(base);
    }

    @Test
    @DisplayName("a LIGHT band logs one INFO line")
    void lightBandLogsAtInfo() {
        mist.withCoastalMist(lightMist(), location(true, false), DATE);

        assertThat(logs.list).singleElement().satisfies(e -> {
            assertThat(e.getLevel()).isEqualTo(Level.INFO);
            assertThat(e.getFormattedMessage())
                    .isEqualTo("[COASTAL MIST] Boulmer 2026-11-02 SUNRISE vis=7200 gap=0.8 low=30 band=LIGHT");
        });
    }

    @Test
    @DisplayName("a NONE band logs one DEBUG line")
    void noneBandLogsAtDebug() {
        AtmosphericData clear = TestAtmosphericData.builder().locationName("Boulmer")
                .targetType(TargetType.SUNRISE).visibility(25_000).temperature(5.0).dewPoint(1.0).build();

        AtmosphericData result = mist.withCoastalMist(clear, location(true, false), DATE);

        assertThat(result.coastalMist().band()).isEqualTo(CoastalMistBand.NONE);
        assertThat(logs.list).singleElement().satisfies(e -> {
            assertThat(e.getLevel()).isEqualTo(Level.DEBUG);
            assertThat(e.getFormattedMessage()).contains("band=NONE");
        });
    }
}
