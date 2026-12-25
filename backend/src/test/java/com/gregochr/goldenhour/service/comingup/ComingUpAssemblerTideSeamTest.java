package com.gregochr.goldenhour.service.comingup;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AlmanacEvent;
import com.gregochr.goldenhour.model.AlmanacKind;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.model.comingup.ComingUpDayRange;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.model.comingup.ComingUpFact;
import com.gregochr.goldenhour.model.comingup.ComingUpResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.TideRunBuilder;
import com.gregochr.goldenhour.service.TideService;
import com.gregochr.solarutils.MoonriseMoonsetCalculator;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Pins the tide half of the "Coming up" feed at {@link ComingUpAssembler}'s public door: the WARN
 * lines (text, level and logger), what a run keeps when a read finds nothing or fails, and the edges
 * of the wording rules. Written before the tide code moved out of the assembler.
 */
@ExtendWith(MockitoExtension.class)
class ComingUpAssemblerTideSeamTest {

    private static final LocalDate DAY = LocalDate.of(2027, 9, 10);
    private static final LocationEntity SEAHAM =
            LocationEntity.builder().id(1L).name("Seaham").lat(54.84).lon(-1.33).build();
    private static final List<LocationEntity> ROSTER = List.of(SEAHAM);

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private TideRunBuilder tideRunBuilder;

    @Mock
    private TideRunPeakHistory tideRunPeakHistory;

    @Mock
    private DailyRangeHistory dailyRangeHistory;

    @Mock
    private TideService tideService;

    private ComingUpAssembler assembler;
    private ListAppender<ILoggingEvent> logs;

    @BeforeEach
    void setUp() {
        assembler = new ComingUpAssembler(locationRepository, tideRunBuilder, tideRunPeakHistory,
                dailyRangeHistory, tideService, new ComingUpScoringProperties(),
                new MoonriseMoonsetCalculator());
        logs = new ListAppender<>();
        logs.start();
        ((Logger) LoggerFactory.getLogger(ComingUpAssembler.class)).addAppender(logs);
    }

    @AfterEach
    void tearDown() {
        ((Logger) LoggerFactory.getLogger(ComingUpAssembler.class)).detachAppender(logs);
    }

    // ── WARN lines ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("a coastal roster failure warns once, naming the cause")
    void rosterFailureWarns() {
        when(locationRepository.findCoastalLocations()).thenThrow(new IllegalStateException("db down"));

        assembler.assemble(DAY, List.of());

        assertWarns("Coastal roster fetch failed — tide-run entries in this build will score without a "
                + "distribution rather than the whole feed failing: java.lang.IllegalStateException: db down");
    }

    @Test
    @DisplayName("a per-day range failure warns with the type and start date, and the card is still served")
    void dayRangeFailureWarns() {
        stubPeak(DAY, DAY.plusDays(1), 4.9);
        when(tideRunBuilder.dailyRangesAt(SEAHAM, dates(DAY, DAY.plusDays(1))))
                .thenThrow(new IllegalStateException("db down"));
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY.plusDays(1), Map.of()));

        assertThat(entry.dayRanges()).isEmpty();
        assertWarns("Coming up: per-day tide ranges unavailable for spring-tide 2027-09-10: "
                + "java.lang.IllegalStateException: db down");
    }

    @Test
    @DisplayName("a year read failure warns with the type and start date, and the bars stay unranked")
    void yearReadFailureWarns() {
        stubPeak(DAY, DAY.plusDays(1), 4.9);
        stubDayRanges(DAY, DAY.plusDays(1), 4.0, 4.9);
        when(dailyRangeHistory.sampleFor(SEAHAM, DAY)).thenThrow(new IllegalStateException("db down"));
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());

        ComingUpEntry entry = only(run("king-tide", DAY, DAY.plusDays(1), Map.of()));

        assertThat(entry.dayRanges()).extracting(ComingUpDayRange::rangePercentile).containsExactly(null, null);
        assertThat(entry.rangeAverageMetres()).isNull();
        assertWarns("Coming up: year of daily tide ranges unavailable for king-tide 2027-09-10: "
                + "java.lang.IllegalStateException: db down");
    }

    @Test
    @DisplayName("a partner that cannot be staged warns with its type and span, is dropped, and marks the feed")
    void partnerFailureWarns() {
        AlmanacEvent moon = event("supermoon", DAY, DAY, "Supermoon", Map.of());
        AlmanacEvent partner = run("spring-tide", DAY, DAY.plusDays(1), Map.of());
        // A null answer is no read failure: it throws past every read guard, into the partner's own.
        when(tideRunBuilder.peakRange(dates(DAY, DAY.plusDays(1)), List.of())).thenReturn(null);

        ComingUpResponse response = assembler.assemble(DAY, List.of(moon), List.of(partner));

        assertThat(response.entries()).extracting(ComingUpEntry::type).containsExactly("supermoon");
        assertThat(response.degraded()).isTrue();
        assertThat(logs.list).singleElement().satisfies(line -> assertThat(line.getFormattedMessage())
                .startsWith("Coming up partner spring-tide 2027-09-10..2027-09-11 could not be staged and was "
                        + "dropped: java.lang.NullPointerException"));
    }

    // ── failed reads degrade ────────────────────────────────────────────────

    @Test
    @DisplayName("an eligible run's peak read that throws warns and leaves the run without figures")
    void peakReadFailureDegrades() {
        when(locationRepository.findCoastalLocations()).thenReturn(ROSTER);
        when(tideRunBuilder.peakRange(dates(DAY, DAY), ROSTER)).thenThrow(new IllegalStateException("peak"));

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of()));

        assertThat(entry.tide()).isNull();
        assertThat(entry.interim()).isTrue();
        assertWarns("Coming up: peak tide range unavailable for spring-tide 2027-09-10: "
                + "java.lang.IllegalStateException: peak");
    }

    @Test
    @DisplayName("an eligible run's statistics read that throws warns and serves no tide field")
    void statsReadFailureDegrades() {
        stubPeak(DAY, DAY, 4.9);
        when(tideService.getTideStats(1L)).thenThrow(new IllegalStateException("stats"));

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of("range", "4.9 m")));

        assertThat(entry.tide()).isNull();
        assertThat(entry.metric()).isEqualTo("4.9 m");
        assertWarns("Coming up: tide statistics unavailable for spring-tide 2027-09-10: "
                + "java.lang.IllegalStateException: stats");
    }

    @Test
    @DisplayName("an eligible run's run-peak history that throws warns and serves no tide field")
    void historyReadFailureDegrades() {
        stubPeak(DAY, DAY, 4.9);
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats("3.3")));
        when(tideRunPeakHistory.peakRanges(SEAHAM, ROSTER, DAY, DAY)).thenThrow(new IllegalStateException("hist"));

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of("range", "4.9 m")));

        assertThat(entry.tide()).isNull();
        assertThat(entry.interim()).isTrue();
        assertWarns("Coming up: run-peak history unavailable for spring-tide 2027-09-10: "
                + "java.lang.IllegalStateException: hist");
    }

    // ── what a run keeps when a read finds nothing ──────────────────────────

    @Test
    @DisplayName("a run with no derivable peak keeps its facts and door, serves no figures, and strips "
            + "the promoted meta but not rangeAnomaly")
    void runWithNoPeak() {
        when(locationRepository.findCoastalLocations()).thenReturn(ROSTER);
        when(tideRunBuilder.peakRange(dates(DAY, DAY.plusDays(1)), ROSTER)).thenReturn(Optional.empty());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY.plusDays(1), fullMeta(DAY.plusDays(1))));

        assertThat(entry.metric()).isNull();
        assertThat(entry.tide()).isNull();
        assertThat(entry.dayRanges()).isEmpty();
        assertThat(entry.rangeAverageMetres()).isNull();
        assertThat(entry.interim()).isTrue();
        assertThat(entry.threshold()).isNull();
        assertThat(entry.superlative()).isNull();
        assertThat(entry.action().label()).isEqualTo("Show coastal spots for 11 Sept →");
        assertThat(entry.action().kind()).isEqualTo("coastal-spots");
        assertThat(entry.facts()).hasSize(4);
        assertThat(entry.meta()).containsOnlyKeys("rangeAnomaly", "partialCoverage", "highWater");
    }

    @Test
    @DisplayName("a run whose tide field was built strips rangeAnomaly too and keeps the unread keys")
    void builtTideFieldStripsEveryPromotedKey() {
        stubPeak(DAY, DAY.plusDays(1), 4.9);
        stubDayRanges(DAY, DAY.plusDays(1), 4.0, 4.9);
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats("3.3")));
        when(tideRunPeakHistory.peakRanges(SEAHAM, ROSTER, DAY, DAY)).thenReturn(List.of());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY.plusDays(1), fullMeta(DAY.plusDays(1))));

        assertThat(entry.tide()).isNotNull();
        assertThat(entry.meta()).containsOnlyKeys("partialCoverage", "highWater");
        verify(dailyRangeHistory).sampleFor(SEAHAM, DAY);
    }

    @Test
    @DisplayName("an empty run-peak history: default magnitude, interim, but the tide field is still built")
    void emptyHistory() {
        stubPeak(DAY, DAY, 4.9);
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats("3.3")));
        when(tideRunPeakHistory.peakRanges(SEAHAM, ROSTER, DAY, DAY)).thenReturn(List.of());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of("range", "4.9 m")));

        assertThat(entry.interim()).isTrue();
        assertThat(entry.bits()).isEqualTo(4.9);
        assertThat(entry.tide().delta()).isEqualTo(1.6);
    }

    @ParameterizedTest
    @CsvSource({"59, true", "60, false"})
    @DisplayName("a history one short of the cold-start floor stays interim; at the floor it does not")
    void coldStartFloor(int observations, boolean interim) {
        stubPeak(DAY, DAY, 4.9);
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats("3.3")));
        when(tideRunPeakHistory.peakRanges(SEAHAM, ROSTER, DAY, DAY))
                .thenReturn(IntStream.range(0, observations).mapToObj(i -> 3.0).toList());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of("range", "4.9 m")));

        assertThat(entry.interim()).isEqualTo(interim);
    }

    @ParameterizedTest
    @CsvSource({"61, 3.1 m", "60, 3.0 m"})
    @DisplayName("the usual figure is the nearest-rank median of an unsorted history, odd or even")
    void usualFigureIsTheNearestRankMedian(int observations, String usual) {
        List<Double> history = new ArrayList<>(
                IntStream.rangeClosed(1, observations).mapToObj(i -> i / 10.0).toList());
        history.addAll(history.subList(0, 7));
        history.subList(0, 7).clear();
        stubPeak(DAY, DAY, 9.0);
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats("3.3")));
        when(tideRunPeakHistory.peakRanges(SEAHAM, ROSTER, DAY, DAY)).thenReturn(history);

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of("range", "9.0 m")));

        assertThat(entry.scoreNote())
                .isEqualTo("An unusually big one — 9.0 m against the usual " + usual + ".");
    }

    @Test
    @DisplayName("delta is the displayed range minus the average, not the raw difference rounded")
    void deltaIsMeasuredFromTheDisplayedRange() {
        stubPeak(DAY, DAY, 4.96);
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats("3.34")));
        when(tideRunPeakHistory.peakRanges(SEAHAM, ROSTER, DAY, DAY)).thenReturn(List.of());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of("range", "5.0 m")));

        assertThat(entry.tide().range()).isEqualTo(5.0);
        assertThat(entry.tide().delta()).isEqualTo(1.7);
    }

    @Test
    @DisplayName("the metric is the tide source's build-time range, even where the peak read here differs")
    void metricIsTheSourceRange() {
        stubPeak(DAY, DAY, 4.9);
        when(tideService.getTideStats(1L)).thenReturn(Optional.of(stats("3.3")));
        when(tideRunPeakHistory.peakRanges(SEAHAM, ROSTER, DAY, DAY)).thenReturn(List.of());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of("range", "5.2 m")));

        assertThat(entry.metric()).isEqualTo("5.2 m");
        assertThat(entry.tide().range()).isEqualTo(4.9);
    }

    // ── dates the meta cannot be read as ────────────────────────────────────

    @ParameterizedTest
    @CsvSource({"peakDate, not-a-date", "figuresFrom, 2027-13-40"})
    @DisplayName("an unreadable date sends the door to the run's start and crowns no day (defensive: the "
            + "source writes ISO dates)")
    void unreadableDate(String key, String value) {
        stubPeak(DAY, DAY.plusDays(1), 4.9);
        stubDayRanges(DAY, DAY.plusDays(1), 4.0, 4.9);
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());
        Map<String, String> meta = new LinkedHashMap<>(Map.of(key, value));
        if ("peakDate".equals(key)) {
            meta.put("figuresFrom", DAY.plusDays(1).toString());
        }

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY.plusDays(1), meta));

        assertThat(entry.action().date()).isEqualTo(DAY);
        assertThat(entry.dayRanges()).extracting(ComingUpDayRange::peak).containsExactly(false, false);
    }

    @Test
    @DisplayName("shoulder dates are trimmed and an unreadable part is skipped (defensive)")
    void shoulderDatesAreTrimmedAndBadPartsSkipped() {
        stubPeak(DAY, DAY.plusDays(1), 4.9);
        List<LocalDate> wanted = dates(DAY.minusDays(1), DAY.plusDays(1));
        when(tideRunBuilder.dailyRangesAt(SEAHAM, wanted))
                .thenReturn(ranges(wanted, 4.0, 4.4, 4.9));
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY.plusDays(1),
                Map.of("shoulderDates", " 2027-09-09 , nope")));

        assertThat(entry.dayRanges()).extracting(ComingUpDayRange::date, ComingUpDayRange::shoulder)
                .containsExactly(tuple(DAY.minusDays(1), true), tuple(DAY, false), tuple(DAY.plusDays(1), false));
    }

    @ParameterizedTest
    @CsvSource({"2026-10-24, 2026-10-26", "2027-03-27, 2027-03-29"})
    @DisplayName("a run across a UK clock change asks for each civil date once")
    void runAcrossAClockChange(LocalDate start, LocalDate end) {
        List<LocalDate> three = List.of(start, start.plusDays(1), end);
        when(locationRepository.findCoastalLocations()).thenReturn(ROSTER);
        when(tideRunBuilder.peakRange(three, ROSTER)).thenReturn(Optional.empty());

        only(run("spring-tide", start, end, Map.of()));

        verify(tideRunBuilder).peakRange(three, ROSTER);
    }

    // ── high-water row edges ────────────────────────────────────────────────

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "-5|at sunrise", "-6|6m before", "59|59m after", "60|1h00 after", "-119|1h59 before"})
    @DisplayName("the offset wording changes at five minutes and at the hour, on both sides")
    void offsetWording(String gap, String words) {
        stubPeak(DAY, DAY, 4.9);
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of("sunriseHw", "07:40",
                "sunriseHwGap", gap, "sunriseHwDate", DAY.toString(), "sunriseHwAligned", "true")));

        assertThat(text(entry.facts().getFirst()))
                .isEqualTo("sunrise\u00a0· HW\u00a007:40, " + words.replace(' ', '\u00a0')
                        + "\u00a0· Fri\u00a010");
    }

    @Test
    @DisplayName("on a partly measured run an aligned row carries no qualifier, and a lone sunset row stands")
    void alignedRowsOnAPartialRun() {
        stubPeak(DAY, DAY, 4.9);
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());

        ComingUpEntry entry = only(run("spring-tide", DAY, DAY, Map.of("sunsetHw", "19:50",
                "sunsetHwGap", "20", "sunsetHwDate", DAY.toString(), "sunsetHwAligned", "true",
                "eventWaterPartial", "true")));

        assertThat(entry.facts()).extracting(ComingUpAssemblerTideSeamTest::text)
                .containsExactly("sunset\u00a0· HW\u00a019:50, 20m\u00a0after\u00a0· Fri\u00a010");
    }

    // ── superlatives across runs ────────────────────────────────────────────

    @Test
    @DisplayName("a single run has no superlative and no threshold")
    void oneRunHasNothingToCompare() {
        stubPeak(DAY, DAY, 4.9);
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());

        ComingUpEntry entry = only(run("king-tide", DAY, DAY, Map.of()));

        assertThat(entry.threshold()).isNull();
        assertThat(entry.superlative()).isNull();
    }

    @Test
    @DisplayName("runs are compared in date order whatever order they arrive in, king and spring alike")
    void comparedInDateOrder() {
        LocalDate later = DAY.plusDays(14);
        stubPeak(DAY, DAY, 4.0);
        stubPeak(later, later, 5.0);
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());

        ComingUpResponse response = assembler.assemble(DAY, List.of(
                run("spring-tide", later, later, Map.of()), run("king-tide", DAY, DAY, Map.of())));

        assertThat(response.entries()).extracting(ComingUpEntry::superlative)
                .containsExactly("biggest until 24 Sept", null);
        assertThat(response.entries()).extracting(ComingUpEntry::threshold).containsExactly(
                "The other 1 run in this window ranged 5.0–5.0 m.",
                "The other 1 run in this window ranged 4.0–4.0 m.");
    }

    @Test
    @DisplayName("a run with no peak range is left out of the comparison")
    void unmeasuredRunIsNotCompared() {
        LocalDate second = DAY.plusDays(14);
        LocalDate third = DAY.plusDays(28);
        stubPeak(DAY, DAY, 4.0);
        stubPeak(third, third, 5.0);
        when(tideRunBuilder.peakRange(List.of(second), ROSTER)).thenReturn(Optional.empty());
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());

        ComingUpResponse response = assembler.assemble(DAY, List.of(run("spring-tide", DAY, DAY, Map.of()),
                run("spring-tide", second, second, Map.of()), run("spring-tide", third, third, Map.of())));

        assertThat(response.entries()).extracting(ComingUpEntry::threshold).containsExactly(
                "The other 1 run in this window ranged 5.0–5.0 m.", null,
                "The other 1 run in this window ranged 4.0–4.0 m.");
    }

    @Test
    @DisplayName("a run whose peak read failed leaves every comparison unsaid: it may have been the biggest")
    void failedPeakDrawsNoComparisons() {
        LocalDate second = DAY.plusDays(14);
        LocalDate third = DAY.plusDays(29);
        stubPeak(second, second, 4.5);
        stubPeak(third, third, 4.8);
        when(tideRunBuilder.peakRange(List.of(DAY), ROSTER)).thenThrow(new IllegalStateException("db down"));
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty());

        ComingUpResponse response = assembler.assemble(DAY, List.of(run("spring-tide", DAY, DAY, Map.of()),
                run("spring-tide", second, second, Map.of()), run("spring-tide", third, third, Map.of())));

        assertThat(response.entries()).extracting(ComingUpEntry::superlative).containsExactly(null, null, null);
        assertThat(response.entries()).extracting(ComingUpEntry::threshold).containsExactly(null, null, null);
    }

    @Test
    @DisplayName("a failed read on a later run marks the feed, not only one on the first")
    void laterRunMarksTheFeed() {
        LocalDate second = DAY.plusDays(14);
        stubPeak(DAY, DAY, 4.0);
        stubPeak(second, second, 4.5);
        when(tideService.getTideStats(1L)).thenReturn(Optional.empty())
                .thenThrow(new IllegalStateException("db down"));

        ComingUpResponse response = assembler.assemble(DAY, List.of(run("spring-tide", DAY, DAY, Map.of()),
                run("spring-tide", second, second, Map.of())));

        assertThat(response.degraded()).isTrue();
    }

    @Test
    @DisplayName("a failed read on a run that a supermoon absorbs still marks the feed")
    void mergedAwayRunStillMarksTheFeed() {
        stubPeak(DAY, DAY, 4.9);
        when(tideService.getTideStats(1L)).thenThrow(new IllegalStateException("db down"));

        ComingUpResponse response = assembler.assemble(DAY, List.of(run("spring-tide", DAY, DAY, Map.of()),
                event("supermoon", DAY, DAY.plusDays(1), "Supermoon", Map.of())));

        assertThat(response.entries()).extracting(ComingUpEntry::type).containsExactly("supermoon");
        assertThat(response.degraded()).isTrue();
    }

    @Test
    @DisplayName("an empty coastal roster is an answer, not a failed read")
    void emptyRosterIsNotAFailure() {
        when(locationRepository.findCoastalLocations()).thenReturn(List.of());
        when(tideRunBuilder.peakRange(List.of(DAY), List.of())).thenReturn(Optional.empty());

        ComingUpResponse response = assembler.assemble(DAY, List.of(run("spring-tide", DAY, DAY, Map.of())));

        assertThat(response.degraded()).isFalse();
    }

    @Test
    @DisplayName("a read that fails for every run warns once per kind per build, and is still tried for each")
    void warningsAreBoundedPerBuild() {
        LocalDate second = DAY.plusDays(14);
        stubPeak(DAY, DAY, 4.0);
        stubPeak(second, second, 4.5);
        when(tideService.getTideStats(1L)).thenThrow(new IllegalStateException("db down"));
        List<AlmanacEvent> runs = List.of(run("spring-tide", DAY, DAY, Map.of()),
                run("spring-tide", second, second, Map.of()));

        assembler.assemble(DAY, runs);
        assembler.assemble(DAY, runs);

        assertThat(logs.list).extracting(ILoggingEvent::getFormattedMessage).containsExactly(
                "Coming up: tide statistics unavailable for spring-tide 2027-09-10: "
                        + "java.lang.IllegalStateException: db down",
                "Coming up: tide statistics unavailable for spring-tide 2027-09-10: "
                        + "java.lang.IllegalStateException: db down");
        verify(tideService, times(4)).getTideStats(1L);
    }

    // ── fixtures ────────────────────────────────────────────────────────────

    private void assertWarns(String message) {
        assertThat(logs.list).extracting(ILoggingEvent::getLevel, ILoggingEvent::getLoggerName,
                ILoggingEvent::getFormattedMessage)
                .containsExactly(tuple(Level.WARN, ComingUpAssembler.class.getName(), message));
    }

    private ComingUpEntry only(AlmanacEvent event) {
        ComingUpResponse response = assembler.assemble(DAY, List.of(event));
        assertThat(response.entries()).hasSize(1);
        return response.entries().getFirst();
    }

    private void stubPeak(LocalDate start, LocalDate end, double metres) {
        when(locationRepository.findCoastalLocations()).thenReturn(ROSTER);
        when(tideRunBuilder.peakRange(dates(start, end), ROSTER))
                .thenReturn(Optional.of(new TideRunBuilder.RunPeak(SEAHAM, metres)));
    }

    private void stubDayRanges(LocalDate start, LocalDate end, double... metres) {
        List<LocalDate> wanted = dates(start, end);
        when(tideRunBuilder.dailyRangesAt(SEAHAM, wanted)).thenReturn(ranges(wanted, metres));
    }

    private static Map<LocalDate, Double> ranges(List<LocalDate> dates, double... metres) {
        Map<LocalDate, Double> out = new LinkedHashMap<>();
        for (int i = 0; i < metres.length; i++) {
            out.put(dates.get(i), metres[i]);
        }
        return out;
    }

    private static List<LocalDate> dates(LocalDate start, LocalDate end) {
        return start.datesUntil(end.plusDays(1)).toList();
    }

    private static Map<String, String> fullMeta(LocalDate peak) {
        Map<String, String> meta = new LinkedHashMap<>(Map.of("range", "4.9 m", "location", "Seaham",
                "peakDate", peak.toString(), "rangeAnomaly", "+1.3", "partialCoverage", "true",
                "highWater", "kept"));
        for (String event : List.of("sunrise", "sunset")) {
            meta.put(event + "Hw", "07:40");
            meta.put(event + "HwGap", "10");
            meta.put(event + "HwDate", peak.toString());
            meta.put(event + "HwAligned", "true");
        }
        meta.put("eventWaterPartial", "true");
        meta.put("shoulderDates", "");
        return meta;
    }

    private static AlmanacEvent run(String type, LocalDate start, LocalDate end, Map<String, String> meta) {
        return event(type, start, end, "Run", meta);
    }

    private static AlmanacEvent event(String type, LocalDate start, LocalDate end, String title,
            Map<String, String> meta) {
        return new AlmanacEvent(start, end, AlmanacKind.ALMANAC, type, title, "detail", meta, List.of());
    }

    private static TideStats stats(String averageRange) {
        return new TideStats(null, null, null, null, 800L, new BigDecimal(averageRange), null, null, null,
                0L, null, null, null, 0L);
    }

    private static String text(ComingUpFact fact) {
        return fact.segments().stream().map(ComingUpFact.Segment::text).reduce("", String::concat);
    }
}
