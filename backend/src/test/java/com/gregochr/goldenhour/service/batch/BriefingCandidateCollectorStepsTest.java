package com.gregochr.goldenhour.service.batch;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.config.FreshnessProperties;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.FreshnessResolver;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.StabilitySnapshotProvider;
import com.gregochr.goldenhour.service.TravelDayService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Exact-value, one-case-per-branch pins for the steps of
 * {@link BriefingCandidateCollector#collectForecastCandidates}: the whole-day skips, the region
 * cache gate, the per-slot location lookup, and their null-slots and empty branches.
 */
@ExtendWith(MockitoExtension.class)
class BriefingCandidateCollectorStepsTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 1, 15);
    private static final LocalDate YESTERDAY = TODAY.minusDays(1);
    private static final LocalDate TOMORROW = TODAY.plusDays(1);
    private static final Clock CLOCK = Clock.fixed(
            TODAY.atTime(12, 0).toInstant(ZoneOffset.UTC), ZoneOffset.UTC);

    @Mock private TravelDayService travelDayService;
    @Mock private LocationService locationService;
    @Mock private BriefingEvaluationService briefingEvaluationService;
    @Mock private StabilitySnapshotProvider stabilitySnapshotProvider;

    private BriefingCandidateCollector collector;

    @BeforeEach
    void setUp() {
        FreshnessProperties props = new FreshnessProperties();
        props.setSettledHours(36);
        props.setTransitionalHours(12);
        props.setUnsettledHours(4);
        props.setSafetyFloorHours(2);
        props.getHorizon().setT0Hours(2);
        props.getHorizon().setT1Hours(8);
        collector = new BriefingCandidateCollector(travelDayService, locationService,
                briefingEvaluationService, new FreshnessResolver(props),
                stabilitySnapshotProvider, CLOCK);
    }

    private static BriefingSlot slot(String name, LocalDate date) {
        return new BriefingSlot(name, date.atTime(8, 0), Verdict.GO, null, null, List.of());
    }

    private static BriefingRegion region(String name, List<BriefingSlot> slots) {
        return new BriefingRegion(name, Verdict.GO, null, List.of(), slots,
                null, null, null, null, null, null);
    }

    private static BriefingEventSummary summary(TargetType type, BriefingRegion... regions) {
        return new BriefingEventSummary(type, List.of(regions), List.of());
    }

    private static DailyBriefingResponse briefing(BriefingDay... days) {
        return new DailyBriefingResponse(LocalDateTime.now(), null, List.of(days),
                null, null, false, List.of(), List.of());
    }

    private static LocationEntity location(String name) {
        LocationEntity l = new LocationEntity();
        l.setName(name);
        l.setId(1L);
        return l;
    }

    private static CandidateCollectionStrategy acceptAll() {
        return (date, targetType) -> true;
    }

    @Test
    @DisplayName("a past day records one PAST_DATE disposition per slot across every event and region, "
            + "and a region with no slots contributes none")
    void pastDayRecordsEverySlotAndToleratesEmptyRegion() {
        BriefingDay day = new BriefingDay(YESTERDAY, List.of(
                summary(TargetType.SUNRISE, region("A", List.of(slot("a1", YESTERDAY))),
                        region("Empty", List.of())),
                summary(TargetType.SUNSET, region("B",
                        List.of(slot("b1", YESTERDAY), slot("b2", YESTERDAY))))));

        BriefingCandidateCollector.Result result =
                collector.collectForecastCandidates(briefing(day), acceptAll());

        assertThat(result.candidates()).isEmpty();
        assertThat(result.dispositions()).containsExactly(
                new CandidateDisposition(null, "a1", YESTERDAY, TargetType.SUNRISE, -1,
                        DispositionCategory.SKIPPED_PAST_DATE, "Date in past"),
                new CandidateDisposition(null, "b1", YESTERDAY, TargetType.SUNSET, -1,
                        DispositionCategory.SKIPPED_PAST_DATE, "Date in past"),
                new CandidateDisposition(null, "b2", YESTERDAY, TargetType.SUNSET, -1,
                        DispositionCategory.SKIPPED_PAST_DATE, "Date in past"));
        verify(travelDayService, never()).isTravelDay(YESTERDAY);
    }

    @Test
    @DisplayName("a past day with no event summaries records nothing")
    void pastDayWithNoEventSummariesRecordsNothing() {
        BriefingCandidateCollector.Result result = collector.collectForecastCandidates(
                briefing(new BriefingDay(YESTERDAY, List.of())), acceptAll());

        assertThat(result.dispositions()).isEmpty();
        assertThat(result.candidates()).isEmpty();
    }

    @Test
    @DisplayName("a travel day records one TRAVEL_DAY disposition per slot, tolerates a slotless region, "
            + "and never asks the strategy")
    void travelDayRecordsEverySlotAndToleratesEmptyRegion() {
        when(travelDayService.isTravelDay(TOMORROW)).thenReturn(true);
        BriefingDay day = new BriefingDay(TOMORROW, List.of(
                summary(TargetType.SUNRISE, region("Empty", List.of()),
                        region("A", List.of(slot("a1", TOMORROW), slot("a2", TOMORROW))))));

        BriefingCandidateCollector.Result result = collector.collectForecastCandidates(
                briefing(day), (date, targetType) -> {
                    throw new AssertionError("strategy must not be consulted on a travel day");
                });

        assertThat(result.candidates()).isEmpty();
        assertThat(result.dispositions()).containsExactly(
                new CandidateDisposition(null, "a1", TOMORROW, TargetType.SUNRISE, 1,
                        DispositionCategory.SKIPPED_TRAVEL_DAY, "Travel day — away"),
                new CandidateDisposition(null, "a2", TOMORROW, TargetType.SUNRISE, 1,
                        DispositionCategory.SKIPPED_TRAVEL_DAY, "Travel day — away"));
    }

    @Test
    @DisplayName("a cached region with no slots is skipped with no dispositions and no candidates")
    void cachedEmptyRegionRecordsNothing() {
        when(travelDayService.isTravelDay(TOMORROW)).thenReturn(false);
        when(briefingEvaluationService.hasFreshEvaluation(
                "Empty|2026-01-16|SUNSET", Duration.ofHours(4))).thenReturn(true);
        BriefingDay day = new BriefingDay(TOMORROW,
                List.of(summary(TargetType.SUNSET, region("Empty", List.of()))));

        BriefingCandidateCollector.Result result =
                collector.collectForecastCandidates(briefing(day), acceptAll());

        assertThat(result.dispositions()).isEmpty();
        assertThat(result.candidates()).isEmpty();
    }

    @Test
    @DisplayName("an uncached region with no slots yields neither candidates nor dispositions")
    void uncachedEmptyRegionYieldsNothing() {
        when(travelDayService.isTravelDay(TOMORROW)).thenReturn(false);
        when(briefingEvaluationService.hasFreshEvaluation(
                "Empty|2026-01-16|SUNSET", Duration.ofHours(4))).thenReturn(false);
        BriefingDay day = new BriefingDay(TOMORROW,
                List.of(summary(TargetType.SUNSET, region("Empty", List.of()))));

        BriefingCandidateCollector.Result result =
                collector.collectForecastCandidates(briefing(day), acceptAll());

        assertThat(result.dispositions()).isEmpty();
        assertThat(result.candidates()).isEmpty();
    }

    @Test
    @DisplayName("known slots become candidates in briefing order, unknown ones an UNKNOWN_LOCATION "
            + "disposition, and the cached region's slots a CACHED disposition")
    void candidatesDispositionsAndOrder() {
        LocationEntity alnwick = location("Alnwick");
        LocationEntity seaham = location("Seaham");
        when(travelDayService.isTravelDay(TOMORROW)).thenReturn(false);
        when(locationService.findAllEnabled()).thenReturn(List.of(alnwick, seaham));
        when(briefingEvaluationService.hasFreshEvaluation(
                "Fresh|2026-01-16|SUNRISE", Duration.ofHours(4))).thenReturn(true);
        when(briefingEvaluationService.hasFreshEvaluation(
                "Open|2026-01-16|SUNRISE", Duration.ofHours(4))).thenReturn(false);
        BriefingDay day = new BriefingDay(TOMORROW, List.of(summary(TargetType.SUNRISE,
                region("Fresh", List.of(slot("Craster", TOMORROW))),
                region("Open", List.of(slot("Seaham", TOMORROW), slot("Ghost", TOMORROW),
                        slot("Alnwick", TOMORROW))))));

        BriefingCandidateCollector.Result result =
                collector.collectForecastCandidates(briefing(day), acceptAll());

        assertThat(result.candidates()).containsExactly(
                new ForecastCandidate(seaham, TOMORROW, TargetType.SUNRISE),
                new ForecastCandidate(alnwick, TOMORROW, TargetType.SUNRISE));
        assertThat(result.dispositions()).containsExactly(
                new CandidateDisposition(null, "Craster", TOMORROW, TargetType.SUNRISE, 1,
                        DispositionCategory.SKIPPED_CACHED,
                        "Fresh cached evaluation within 4h (T+1, UNSETTLED)"),
                new CandidateDisposition(null, "Ghost", TOMORROW, TargetType.SUNRISE, 1,
                        DispositionCategory.SKIPPED_UNKNOWN_LOCATION,
                        "Location not found in enabled set"));
    }

    @Test
    @DisplayName("a strategy that bypasses the cache gate never asks the cache and evaluates the slot")
    void bypassingStrategyNeverAsksTheCache() {
        LocationEntity alnwick = location("Alnwick");
        when(travelDayService.isTravelDay(TOMORROW)).thenReturn(false);
        when(locationService.findAllEnabled()).thenReturn(List.of(alnwick));
        BriefingDay day = new BriefingDay(TOMORROW, List.of(summary(TargetType.SUNSET,
                region("R", List.of(slot("Alnwick", TOMORROW))))));
        CandidateCollectionStrategy bypass = new CandidateCollectionStrategy() {
            @Override
            public boolean includes(LocalDate date, TargetType targetType) {
                return true;
            }

            @Override
            public boolean bypassesCacheGate() {
                return true;
            }
        };

        BriefingCandidateCollector.Result result =
                collector.collectForecastCandidates(briefing(day), bypass);

        assertThat(result.candidates()).containsExactly(
                new ForecastCandidate(alnwick, TOMORROW, TargetType.SUNSET));
        assertThat(result.dispositions()).isEmpty();
        verify(briefingEvaluationService, never()).hasFreshEvaluation(
                "R|2026-01-16|SUNSET", Duration.ofHours(4));
    }

    @Test
    @DisplayName("a briefing with no days yields empty candidates and dispositions")
    void emptyBriefingYieldsNothing() {
        BriefingCandidateCollector.Result result =
                collector.collectForecastCandidates(briefing(), acceptAll());

        assertThat(result.candidates()).isEmpty();
        assertThat(result.dispositions()).isEmpty();
    }

    @Test
    @DisplayName("the CACHED skip logs a WARN with the region key, horizon, stability, threshold hours "
            + "and slot count")
    void cachedSkipLogsKeyHorizonStabilityThresholdAndSlotCount() {
        when(travelDayService.isTravelDay(TOMORROW)).thenReturn(false);
        when(briefingEvaluationService.hasFreshEvaluation(
                "Fresh|2026-01-16|SUNRISE", Duration.ofHours(4))).thenReturn(true);
        BriefingDay day = new BriefingDay(TOMORROW, List.of(summary(TargetType.SUNRISE,
                region("Fresh", List.of(slot("Craster", TOMORROW), slot("Seaham", TOMORROW))))));
        Logger logger = (Logger) LoggerFactory.getLogger(ForecastTaskCollector.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            collector.collectForecastCandidates(briefing(day), acceptAll());
        } finally {
            logger.detachAppender(appender);
        }

        ILoggingEvent cachedLine = appender.list.stream()
                .filter(e -> e.getFormattedMessage().contains("reason=CACHED"))
                .findFirst().orElseThrow();
        assertThat(cachedLine.getLevel()).isEqualTo(Level.WARN);
        assertThat(cachedLine.getFormattedMessage()).isEqualTo(
                "[BATCH DIAG] SKIP region Fresh|2026-01-16|SUNRISE | reason=CACHED "
                        + "(T+1, stability=UNSETTLED, threshold=4h, 2 slots skipped)");
        assertThat(cachedLine.getArgumentArray()).containsExactly(
                "Fresh|2026-01-16|SUNRISE", 1, ForecastStability.UNSETTLED, 4L, 2);
    }
}
