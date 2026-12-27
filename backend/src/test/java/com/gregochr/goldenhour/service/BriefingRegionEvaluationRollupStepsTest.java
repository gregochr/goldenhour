package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.Confidence;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.Verdict;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for the named steps {@link BriefingRegionEvaluationRollup#rollUpRegion} is built from (the
 * rating statistics, the zero-coverage line and the batch-triage names, plus {@link BriefingRegionJudgement}:
 * the fresh display verdict and the confidence).
 * Each step is called directly, with hand-computed expectations.
 */
class BriefingRegionEvaluationRollupStepsTest {

    private static final LocalDate DATE = LocalDate.of(2026, 12, 10);
    private static final LocalDateTime EVENT_TIME = LocalDateTime.of(2026, 12, 10, 8, 0);
    private static final BriefingSlot.WeatherConditions WEATHER =
            new BriefingSlot.WeatherConditions(
                    20, BigDecimal.ZERO, 15000, 70, 10.0, 8.0, 0, BigDecimal.ONE, 30, 40);

    private Logger logger;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void attachAppender() {
        logger = (Logger) LoggerFactory.getLogger(BriefingRegionEvaluationRollup.class);
        appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
    }

    @AfterEach
    void detachAppender() {
        logger.detachAppender(appender);
    }

    private static BriefingSlot slot(String name, Integer rating, boolean canopy, boolean triaged) {
        return new BriefingSlot(null, name, EVENT_TIME, Verdict.GO, WEATHER, BriefingSlot.TideInfo.NONE,
                List.of(), rating, null, null, null, null, DisplayVerdict.UNRATED, null, canopy, null, null,
                null, false, triaged, null);
    }

    private static BriefingRegion region(Verdict verdict, DisplayVerdict display) {
        return new BriefingRegion("Northumberland", verdict, "Clear", List.of(), List.of(), 10.0, 9.0, 3.0, 0,
                "Gloss", "Detail", display, 0);
    }

    // ratingStatsOf

    @Test
    void ratingStatsOf_emptySlotList_isEmptyStats() {
        BriefingRatingStats.Stats stats = BriefingRegionEvaluationRollup.ratingStatsOf(
                List.of(), "Northumberland", DATE, TargetType.SUNRISE);

        assertThat(stats).isEqualTo(BriefingRatingStats.Stats.empty());
    }

    @Test
    void ratingStatsOf_nullRatingsAreSkipped_ratedOnesAreAveraged() {
        List<BriefingSlot> slots = List.of(
                slot("A", 5, false, false), slot("B", null, false, false), slot("C", 2, false, false));

        BriefingRatingStats.Stats stats = BriefingRegionEvaluationRollup.ratingStatsOf(
                slots, "Northumberland", DATE, TargetType.SUNRISE);

        assertThat(stats).isEqualTo(new BriefingRatingStats.Stats(2, 1L, 0L, 3.5, 2, 5));
    }

    @Test
    void ratingStatsOf_woodIsCountedWhenRated_becauseItIsPassedInTheList() {
        List<BriefingSlot> slots = List.of(slot("Wood", 3, true, false), slot("Sky", 4, false, false));

        BriefingRatingStats.Stats stats = BriefingRegionEvaluationRollup.ratingStatsOf(
                slots, "Northumberland", DATE, TargetType.SUNSET);

        assertThat(stats).isEqualTo(new BriefingRatingStats.Stats(2, 1L, 1L, 3.5, 3, 4));
    }

    // logZeroCoverageIfExpected

    @Test
    void logZeroCoverage_noCoverageScoreableSlotsAndFlagOn_logsOnce() {
        BriefingRegionEvaluationRollup.logZeroCoverageIfExpected(
                region(Verdict.GO, DisplayVerdict.UNRATED), List.of(slot("A", null, false, false)), DATE,
                TargetType.SUNRISE, BriefingRatingStats.Stats.empty(), true);

        assertThat(appender.list).hasSize(1);
        assertThat(appender.list.getFirst().getLevel()).isEqualTo(Level.INFO);
        assertThat(appender.list.getFirst().getFormattedMessage()).startsWith(
                "[ZERO COVERAGE] region=Northumberland date=2026-12-10 target=SUNRISE briefingVerdict=GO "
                        + "scoredCount=0 (honesty filter will blank it at API read time,");
    }

    @Test
    void logZeroCoverage_flagOff_logsNothing() {
        BriefingRegionEvaluationRollup.logZeroCoverageIfExpected(
                region(Verdict.GO, DisplayVerdict.UNRATED), List.of(slot("A", null, false, false)), DATE,
                TargetType.SUNRISE, BriefingRatingStats.Stats.empty(), false);

        assertThat(appender.list).isEmpty();
    }

    @Test
    void logZeroCoverage_coveragePresent_logsNothing() {
        BriefingRegionEvaluationRollup.logZeroCoverageIfExpected(
                region(Verdict.GO, DisplayVerdict.UNRATED), List.of(slot("A", 4, false, false)), DATE,
                TargetType.SUNRISE, new BriefingRatingStats.Stats(1, 1L, 0L, 4.0, 4, 4), true);

        assertThat(appender.list).isEmpty();
    }

    @Test
    void logZeroCoverage_onlyUnscoredCanopySlots_logsNothing() {
        BriefingRegionEvaluationRollup.logZeroCoverageIfExpected(
                region(Verdict.GO, DisplayVerdict.UNRATED), List.of(slot("Wood", null, true, false)), DATE,
                TargetType.SUNRISE, BriefingRatingStats.Stats.empty(), true);

        assertThat(appender.list).isEmpty();
    }

    @Test
    void logZeroCoverage_noSlotsAtAll_logsNothing() {
        BriefingRegionEvaluationRollup.logZeroCoverageIfExpected(
                region(Verdict.GO, DisplayVerdict.UNRATED), List.of(), DATE, TargetType.SUNRISE,
                BriefingRatingStats.Stats.empty(), true);

        assertThat(appender.list).isEmpty();
    }

    // triagedNamesOf

    @Test
    void triagedNamesOf_emptyList_isEmptySet() {
        assertThat(BriefingRegionEvaluationRollup.triagedNamesOf(List.of())).isEmpty();
    }

    @Test
    void triagedNamesOf_onlyStampedSlotsAreNamed_ratedOrNot() {
        List<BriefingSlot> slots = List.of(
                slot("A", null, false, true), slot("B", null, false, false), slot("C", 4, false, true));

        assertThat(BriefingRegionEvaluationRollup.triagedNamesOf(slots)).isEqualTo(Set.of("A", "C"));
    }

    // freshVerdictOf

    private static final BriefingRatingStats.Stats FOUR_STAR = new BriefingRatingStats.Stats(6, 6L, 0L, 4.0, 4, 4);
    private static final BriefingRatingStats.Stats TWO_STAR = new BriefingRatingStats.Stats(6, 0L, 0L, 2.0, 2, 2);

    @Test
    void freshVerdictOf_sufficientSample_readsTheRatedAverage() {
        DisplayVerdict verdict = BriefingRegionJudgement.freshVerdictOf(
                region(Verdict.STANDDOWN, DisplayVerdict.STAND_DOWN), FOUR_STAR, true, 6,
                new ConfidenceDeriver.RegionRoster(6, 6));

        assertThat(verdict).isEqualTo(DisplayVerdict.WORTH_IT);
    }

    @Test
    void freshVerdictOf_sufficientSampleLowAverage_standsDown() {
        DisplayVerdict verdict = BriefingRegionJudgement.freshVerdictOf(
                region(Verdict.GO, DisplayVerdict.UNRATED), TWO_STAR, true, 6,
                new ConfidenceDeriver.RegionRoster(6, 6));

        assertThat(verdict).isEqualTo(DisplayVerdict.STAND_DOWN);
    }

    @Test
    void freshVerdictOf_insufficientButExaminedAndUnrated_standsDown() {
        DisplayVerdict verdict = BriefingRegionJudgement.freshVerdictOf(
                region(Verdict.GO, DisplayVerdict.UNRATED), BriefingRatingStats.Stats.empty(), false, 3,
                new ConfidenceDeriver.RegionRoster(4, 4));

        assertThat(verdict).isEqualTo(DisplayVerdict.STAND_DOWN);
    }

    @Test
    void freshVerdictOf_insufficientAndNotExamined_fallsBackToTriageVerdict() {
        DisplayVerdict verdict = BriefingRegionJudgement.freshVerdictOf(
                region(Verdict.GO, DisplayVerdict.UNRATED), BriefingRatingStats.Stats.empty(), false, 1,
                new ConfidenceDeriver.RegionRoster(4, 4));

        assertThat(verdict).isEqualTo(DisplayVerdict.UNRATED);
    }

    @Test
    void freshVerdictOf_insufficientWithRatingsBelowGate_fallsBackEvenWhenRated() {
        BriefingRatingStats.Stats thin = new BriefingRatingStats.Stats(2, 2L, 0L, 5.0, 5, 5);

        DisplayVerdict verdict = BriefingRegionJudgement.freshVerdictOf(
                region(Verdict.STANDDOWN, DisplayVerdict.WORTH_IT), thin, false, 2,
                new ConfidenceDeriver.RegionRoster(10, 10));

        assertThat(verdict).isEqualTo(DisplayVerdict.STAND_DOWN);
    }

    // confidenceOf

    private static final BriefingRatingStats.Stats SPREAD = new BriefingRatingStats.Stats(8, 4L, 0L, 3.0, 1, 5);

    @Test
    void confidenceOf_nothingScoredAnywhere_isNull() {
        Confidence confidence = BriefingRegionJudgement.confidenceOf(
                DATE, DATE, BriefingRatingStats.Stats.empty(), BriefingRatingStats.Stats.empty(), true,
                new ConfidenceDeriver.RegionRoster(8, 8));

        assertThat(confidence).isNull();
    }

    @Test
    void confidenceOf_onlyAWoodScored_isExplicitlyLow() {
        Confidence confidence = BriefingRegionJudgement.confidenceOf(
                DATE, DATE, new BriefingRatingStats.Stats(1, 1L, 0L, 4.0, 4, 4),
                BriefingRatingStats.Stats.empty(), false, new ConfidenceDeriver.RegionRoster(8, 8));

        assertThat(confidence).isEqualTo(Confidence.LOW);
    }

    @Test
    void confidenceOf_ratedButSampleInsufficient_isLowEvenToday() {
        Confidence confidence = BriefingRegionJudgement.confidenceOf(
                DATE, DATE, FOUR_STAR, FOUR_STAR, false, new ConfidenceDeriver.RegionRoster(12, 12));

        assertThat(confidence).isEqualTo(Confidence.LOW);
    }

    @Test
    void confidenceOf_sufficientSampleToday_isHigh() {
        Confidence confidence = BriefingRegionJudgement.confidenceOf(
                DATE, DATE, FOUR_STAR, FOUR_STAR, true, new ConfidenceDeriver.RegionRoster(12, 12));

        assertThat(confidence).isEqualTo(Confidence.HIGH);
    }

    @Test
    void confidenceOf_twoDaysAhead_isMedium() {
        Confidence confidence = BriefingRegionJudgement.confidenceOf(
                DATE.plusDays(2), DATE, FOUR_STAR, FOUR_STAR, true, new ConfidenceDeriver.RegionRoster(12, 12));

        assertThat(confidence).isEqualTo(Confidence.MEDIUM);
    }

    @Test
    void confidenceOf_fourDaysAhead_isLow() {
        Confidence confidence = BriefingRegionJudgement.confidenceOf(
                DATE.plusDays(4), DATE, FOUR_STAR, FOUR_STAR, true, new ConfidenceDeriver.RegionRoster(12, 12));

        assertThat(confidence).isEqualTo(Confidence.LOW);
    }

    @Test
    void confidenceOf_wideSpreadDowngradesTodayByOneBand() {
        Confidence confidence = BriefingRegionJudgement.confidenceOf(
                DATE, DATE, SPREAD, SPREAD, true, new ConfidenceDeriver.RegionRoster(12, 12));

        assertThat(confidence).isEqualTo(Confidence.MEDIUM);
    }

    @Test
    void confidenceOf_pastDate_isHigh() {
        Confidence confidence = BriefingRegionJudgement.confidenceOf(
                DATE.minusDays(3), DATE, FOUR_STAR, FOUR_STAR, true, new ConfidenceDeriver.RegionRoster(12, 12));

        assertThat(confidence).isEqualTo(Confidence.HIGH);
    }
}
