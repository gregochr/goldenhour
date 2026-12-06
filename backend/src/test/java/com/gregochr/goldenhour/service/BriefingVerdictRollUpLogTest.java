package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.Verdict;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins {@code rollUpVerdict}'s DEBUG line, which keeps the evaluator over the per-class JaCoCo floor now that
 * the text builders have moved out.
 */
class BriefingVerdictRollUpLogTest {

    private final BriefingVerdictEvaluator evaluator = new BriefingVerdictEvaluator();
    private Logger logger;
    private Level originalLevel;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void attach() {
        logger = (Logger) LoggerFactory.getLogger(BriefingVerdictEvaluator.class);
        originalLevel = logger.getLevel();
        logger.setLevel(Level.DEBUG);
        appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
    }

    @AfterEach
    void detach() {
        logger.detachAppender(appender);
        logger.setLevel(originalLevel);
    }

    private static BriefingSlot slot(String name, Verdict verdict) {
        return new BriefingSlot(name, LocalDateTime.of(2026, 3, 25, 5, 47), verdict,
                new BriefingSlot.WeatherConditions(20, BigDecimal.ZERO, 15000, 70,
                        8.0, null, null, BigDecimal.ONE, 0, 0),
                BriefingSlot.TideInfo.NONE, List.of());
    }

    @Test
    @DisplayName("roll-up logs the sample name, counts, percentages to one decimal and the verdict")
    void debugLineCarriesCountsAndPercentages() {
        Verdict result = evaluator.rollUpVerdict(List.of(slot("Bamburgh", Verdict.GO),
                slot("Seahouses", Verdict.MARGINAL), slot("Craster", Verdict.MARGINAL),
                slot("Alnmouth", Verdict.STANDDOWN)));

        assertThat(result).isEqualTo(Verdict.GO);
        assertThat(appender.list).hasSize(1);
        assertThat(appender.list.get(0).getFormattedMessage()).isEqualTo(
                "[VERDICT] sample=Bamburgh goCount=1 marginalCount=2 totalViable=3 totalLocations=4"
                        + " goPercent=33.3 viablePercent=75.0 verdict=GO");
    }

    @Test
    @DisplayName("roll-up with no viable slot returns STANDDOWN before logging anything")
    void noViableSlotsLogsNothing() {
        Verdict result = evaluator.rollUpVerdict(List.of(slot("Bamburgh", Verdict.STANDDOWN)));

        assertThat(result).isEqualTo(Verdict.STANDDOWN);
        assertThat(appender.list).isEmpty();
    }
}
