package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.model.runs.NoteTone;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostDay;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostTotals;
import com.gregochr.goldenhour.model.runs.RunCostResponse.Direction;
import com.gregochr.goldenhour.model.runs.RunCostResponse.LocationsPair;
import com.gregochr.goldenhour.model.runs.RunDeepKind;
import com.gregochr.goldenhour.model.runs.RunDeepStatus;
import com.gregochr.goldenhour.model.runs.RunDeepType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins each named step of {@link RunsCostService#cost} on exact values, one case per branch, so the split of the long
 * method into steps cannot change a figure.
 */
class RunsCostStepsTest {

    private static final LocalDate TODAY = LocalDate.parse("2026-11-02");
    private static final LocalDate SPLIT = LocalDate.parse("2026-10-19");

    private static DeepRun run(RunDeepType type, String start, Long micro, boolean complete, double gbp,
            Integer locations) {
        return new DeepRun("job-1", RunDeepKind.JOB, type, null, null, "n", null, Instant.parse(start), null, null,
                micro, complete, gbp, RunDeepStatus.DONE, null, NoteTone.INFO, null, null, null, null, null, null,
                locations, false);
    }

    private static RunsCostService.Tally tally(DeepRun... runs) {
        RunsCostService.Tally t = new RunsCostService.Tally();
        for (DeepRun r : runs) {
            t.add(r, r.startedAt().isBefore(Instant.parse("2026-10-19T00:00:00Z")) ? 0 : 1);
        }
        return t;
    }

    @Test
    @DisplayName("window: a rolling period of 14 days is 28 days back, split 14 back, ending yesterday")
    void rollingWindow() {
        CostWindow w = CostWindow.rolling(TODAY, 14);

        assertThat(w.days()).isEqualTo(14);
        assertThat(w.firstDay()).isEqualTo(LocalDate.parse("2026-10-05"));
        assertThat(w.splitDay()).isEqualTo(SPLIT);
        assertThat(w.lastDay()).isEqualTo(LocalDate.parse("2026-11-01"));
    }

    @Test
    @DisplayName("window: all time starts at the earliest day, splits there, and counts the days inclusively")
    void allTimeWindowFromEarliest() {
        CostWindow w = CostWindow.allTime(TODAY, LocalDate.parse("2026-10-23"));

        assertThat(w.firstDay()).isEqualTo(LocalDate.parse("2026-10-23"));
        assertThat(w.splitDay()).isEqualTo(LocalDate.parse("2026-10-23"));
        assertThat(w.lastDay()).isEqualTo(LocalDate.parse("2026-11-01"));
        assertThat(w.days()).isEqualTo(10);
    }

    @Test
    @DisplayName("window: all time with an earliest day after yesterday is clamped to yesterday, one day")
    void allTimeWindowClampedToYesterday() {
        CostWindow w = CostWindow.allTime(TODAY, TODAY);

        assertThat(w.firstDay()).isEqualTo(LocalDate.parse("2026-11-01"));
        assertThat(w.days()).isEqualTo(1);
    }

    @Test
    @DisplayName("tally: a run with a known cost adds its pounds, micro-dollars and one run to its period only")
    void tallyKnownCost() {
        RunsCostService.Tally t = tally(run(RunDeepType.OVERNIGHT, "2026-10-25T04:00:00Z", 2_000_000L, true, 1.5,
                null));

        assertThat(t.gbp(1)).isEqualTo(1.5);
        assertThat(t.micro(1)).isEqualTo(2_000_000L);
        assertThat(t.runs(1)).isEqualTo(1);
        assertThat(t.gbp(0)).isZero();
        assertThat(t.micro(0)).isZero();
        assertThat(t.runs(0)).isZero();
        assertThat(t.complete()).isTrue();
    }

    @Test
    @DisplayName("tally: a run with no stored micro-dollars still counts as a run and adds nothing to the micro sum")
    void tallyNullMicro() {
        RunsCostService.Tally t = tally(run(RunDeepType.OVERNIGHT, "2026-10-10T04:00:00Z", null, true, 0.0, null));

        assertThat(t.runs(0)).isEqualTo(1);
        assertThat(t.micro(0)).isZero();
    }

    @Test
    @DisplayName("tally: an ASK_READY run with a location count adds it, and counts the run as one that reported")
    void tallyAskLocations() {
        RunsCostService.Tally t = tally(
                run(RunDeepType.ASK_READY, "2026-10-25T04:00:00Z", 1L, true, 0.1, 40),
                run(RunDeepType.ASK_READY, "2026-10-26T04:00:00Z", 1L, true, 0.1, 21));

        assertThat(t.locations(1)).isEqualTo(61L);
        assertThat(t.locationRuns(1)).isEqualTo(2);
        assertThat(t.runs(1)).isEqualTo(2);
    }

    @Test
    @DisplayName("tally: an ASK_READY run without a location count, or a different type with one, adds no locations")
    void tallyLocationsIgnored() {
        RunsCostService.Tally ask = tally(run(RunDeepType.ASK_READY, "2026-10-25T04:00:00Z", 1L, true, 0.1, null));
        RunsCostService.Tally other = tally(run(RunDeepType.OVERNIGHT, "2026-10-25T04:00:00Z", 1L, true, 0.1, 9));

        assertThat(ask.locations(1)).isZero();
        assertThat(ask.locationRuns(1)).isZero();
        assertThat(other.locations(1)).isZero();
        assertThat(other.locationRuns(1)).isZero();
    }

    @Test
    @DisplayName("tally: one run of unknown cost marks the whole tally incomplete")
    void tallyIncomplete() {
        RunsCostService.Tally t = tally(
                run(RunDeepType.OVERNIGHT, "2026-10-25T04:00:00Z", 1L, true, 0.1, null),
                run(RunDeepType.OVERNIGHT, "2026-10-26T04:00:00Z", null, false, 0.0, null));

        assertThat(t.complete()).isFalse();
    }

    @Test
    @DisplayName("spend: rows split into periods at the split day, by civil day and type, marking incomplete days")
    void spendBucketsRows() {
        List<DeepRun> rows = List.of(
                run(RunDeepType.OVERNIGHT, "2026-10-18T22:00:00Z", 1L, true, 1.0, null),
                run(RunDeepType.OVERNIGHT, "2026-10-19T04:00:00Z", 1L, true, 2.0, null),
                run(RunDeepType.OVERNIGHT, "2026-10-19T05:00:00Z", null, false, 0.0, null));

        RunsCostService.Spend spend = RunsCostService.spend(rows, SPLIT);

        assertThat(spend.last()).isEqualTo(2.0);
        assertThat(spend.prior()).isEqualTo(1.0);
        assertThat(spend.lastMicro()).isEqualTo(1L);
        assertThat(spend.complete()).isFalse();
        assertThat(spend.perDay().get(LocalDate.parse("2026-10-19")).get(RunDeepType.OVERNIGHT)).isEqualTo(2.0);
        assertThat(spend.dayComplete()).containsOnlyKeys(LocalDate.parse("2026-10-19"));
        assertThat(spend.dayComplete().get(LocalDate.parse("2026-10-19"))).isFalse();
    }

    @Test
    @DisplayName("spend: no rows is zero, complete, with no types")
    void spendEmpty() {
        RunsCostService.Spend spend = RunsCostService.spend(List.of(), SPLIT);

        assertThat(spend.last()).isZero();
        assertThat(spend.prior()).isZero();
        assertThat(spend.lastMicro()).isZero();
        assertThat(spend.complete()).isTrue();
        assertThat(spend.tallies()).isEmpty();
    }

    @Test
    @DisplayName("days: every day of the window appears, empty days as zero and complete, incomplete days marked")
    void daysFillTheWindow() {
        CostWindow window = new CostWindow(2, LocalDate.parse("2026-10-30"), LocalDate.parse("2026-10-31"),
                LocalDate.parse("2026-11-01"));
        Map<LocalDate, Map<RunDeepType, Double>> perDay = Map.of(LocalDate.parse("2026-10-31"),
                new EnumMap<>(Map.of(RunDeepType.OVERNIGHT, 1.234)));
        RunsCostService.Spend spend = new RunsCostService.Spend(perDay,
                Map.of(LocalDate.parse("2026-10-31"), false), new EnumMap<>(RunDeepType.class));

        List<CostDay> days = RunsCostService.days(window, spend);

        assertThat(days).extracting(CostDay::date).containsExactly(LocalDate.parse("2026-10-30"),
                LocalDate.parse("2026-10-31"), LocalDate.parse("2026-11-01"));
        assertThat(days).extracting(CostDay::totalGbp).containsExactly(new BigDecimal("0.00"),
                new BigDecimal("1.23"), new BigDecimal("0.00"));
        assertThat(days).extracting(CostDay::costComplete).containsExactly(true, false, true);
    }

    @Test
    @DisplayName("totals: pence, dollars, the rate to four places, per-day figures and completeness from the spend")
    void totalsFromSpend() {
        RunsCostService.Spend spend = RunsCostService.spend(List.of(
                run(RunDeepType.OVERNIGHT, "2026-10-10T04:00:00Z", 1_000_000L, true, 1.0, null),
                run(RunDeepType.OVERNIGHT, "2026-10-25T04:00:00Z", 3_000_000L, true, 1.5, null)), SPLIT);
        RunFx fx = new RunFx(List.of(), 0.8);
        CostWindow window = CostWindow.rolling(TODAY, 14);

        CostTotals totals = RunsCostService.totals(spend, fx, window);

        assertThat(totals.lastGbp()).isEqualTo(new BigDecimal("1.50"));
        assertThat(totals.priorGbp()).isEqualTo(new BigDecimal("1.00"));
        assertThat(totals.deltaGbp()).isEqualTo(new BigDecimal("0.50"));
        assertThat(totals.deltaPercent()).isEqualTo(50);
        assertThat(totals.lastUsd()).isEqualTo(new BigDecimal("3.00"));
        assertThat(totals.fxRate()).isEqualTo(new BigDecimal("0.8000"));
        assertThat(totals.perDayLast()).isEqualTo(new BigDecimal("0.11"));
        assertThat(totals.perDayPrior()).isEqualTo(new BigDecimal("0.07"));
        assertThat(totals.costComplete()).isTrue();
    }

    @Test
    @DisplayName("dayGbp: each day's pounds are the sum over its types")
    void dayGbpSumsTypes() {
        Map<RunDeepType, Double> types = new EnumMap<>(RunDeepType.class);
        types.put(RunDeepType.OVERNIGHT, 1.25);
        types.put(RunDeepType.ASK_READY, 0.5);

        Map<LocalDate, Double> sums = RunsCostService.dayGbp(Map.of(LocalDate.parse("2026-10-19"), types));

        assertThat(sums).containsOnly(Map.entry(LocalDate.parse("2026-10-19"), 1.75));
    }

    @Test
    @DisplayName("direction: no percentage is FLAT")
    void directionNull() {
        assertThat(RunsCostService.direction(null)).isEqualTo(Direction.FLAT);
    }

    @Test
    @DisplayName("direction: plus or minus 9 is FLAT, plus 10 is UP, minus 10 is DOWN")
    void directionBoundary() {
        assertThat(RunsCostService.direction(9)).isEqualTo(Direction.FLAT);
        assertThat(RunsCostService.direction(-9)).isEqualTo(Direction.FLAT);
        assertThat(RunsCostService.direction(10)).isEqualTo(Direction.UP);
        assertThat(RunsCostService.direction(-10)).isEqualTo(Direction.DOWN);
        assertThat(RunsCostService.direction(0)).isEqualTo(Direction.FLAT);
    }

    @Test
    @DisplayName("topMover: the type whose spend moved furthest, up or down; none when there are no types")
    void topMoverByAbsoluteChange() {
        Map<RunDeepType, RunsCostService.Tally> tallies = new EnumMap<>(RunDeepType.class);
        tallies.put(RunDeepType.OVERNIGHT, tally(
                run(RunDeepType.OVERNIGHT, "2026-10-10T04:00:00Z", 1L, true, 5.0, null),
                run(RunDeepType.OVERNIGHT, "2026-10-25T04:00:00Z", 1L, true, 1.0, null)));
        tallies.put(RunDeepType.ASK_READY, tally(
                run(RunDeepType.ASK_READY, "2026-10-10T04:00:00Z", 1L, true, 1.0, null),
                run(RunDeepType.ASK_READY, "2026-10-25T04:00:00Z", 1L, true, 3.0, null)));

        assertThat(RunsCostService.topMover(tallies)).isEqualTo(RunDeepType.OVERNIGHT);
        assertThat(RunsCostService.topMover(new EnumMap<>(RunDeepType.class))).isNull();
    }

    @Test
    @DisplayName("asOften: no top type is false")
    void asOftenNoTop() {
        assertThat(RunsCostService.asOften(null)).isFalse();
    }

    @Test
    @DisplayName("asOften: no runs in either period is true")
    void asOftenNoRuns() {
        assertThat(RunsCostService.asOften(new RunsCostService.Tally())).isTrue();
    }

    @Test
    @DisplayName("asOften: runs only in the last period have no percentage, so false")
    void asOftenNoBase() {
        assertThat(RunsCostService.asOften(
                tally(run(RunDeepType.OVERNIGHT, "2026-10-25T04:00:00Z", 1L, true, 1.0, null)))).isFalse();
    }

    @Test
    @DisplayName("asOften: a run count moving 9% is true, 10% is false")
    void asOftenBoundary() {
        RunsCostService.Tally nine = new RunsCostService.Tally();
        RunsCostService.Tally ten = new RunsCostService.Tally();
        for (int i = 0; i < 100; i++) {
            nine.add(run(RunDeepType.OVERNIGHT, "2026-10-10T04:00:00Z", 1L, true, 1.0, null), 0);
            ten.add(run(RunDeepType.OVERNIGHT, "2026-10-10T04:00:00Z", 1L, true, 1.0, null), 0);
        }
        for (int i = 0; i < 109; i++) {
            nine.add(run(RunDeepType.OVERNIGHT, "2026-10-25T04:00:00Z", 1L, true, 1.0, null), 1);
        }
        for (int i = 0; i < 110; i++) {
            ten.add(run(RunDeepType.OVERNIGHT, "2026-10-25T04:00:00Z", 1L, true, 1.0, null), 1);
        }

        assertThat(RunsCostService.asOften(nine)).isTrue();
        assertThat(RunsCostService.asOften(ten)).isFalse();
    }

    @Test
    @DisplayName("scaledMultiple: null stays null, otherwise one decimal place half-up")
    void scaledMultipleRounding() {
        assertThat(RunsCostService.scaledMultiple(null)).isNull();
        assertThat(RunsCostService.scaledMultiple(1.25)).isEqualTo(new BigDecimal("1.3"));
        assertThat(RunsCostService.scaledMultiple(1.24)).isEqualTo(new BigDecimal("1.2"));
    }

    @Test
    @DisplayName("locationsPair: ASK_READY with a location average in both periods pairs last and prior")
    void locationsPairBoth() {
        RunsCostService.Tally t = tally(
                run(RunDeepType.ASK_READY, "2026-10-10T04:00:00Z", 1L, true, 1.0, 10),
                run(RunDeepType.ASK_READY, "2026-10-25T04:00:00Z", 1L, true, 1.0, 14));

        assertThat(RunsCostService.locationsPair(RunDeepType.ASK_READY, t)).isEqualTo(new LocationsPair(14, 10));
    }

    @Test
    @DisplayName("locationsPair: no pair for another type, a missing prior average, a missing last average or no top")
    void locationsPairAbsent() {
        RunsCostService.Tally onlyLast = tally(
                run(RunDeepType.ASK_READY, "2026-10-25T04:00:00Z", 1L, true, 1.0, 14));
        RunsCostService.Tally onlyPrior = tally(
                run(RunDeepType.ASK_READY, "2026-10-10T04:00:00Z", 1L, true, 1.0, 14));

        assertThat(RunsCostService.locationsPair(RunDeepType.OVERNIGHT, onlyLast)).isNull();
        assertThat(RunsCostService.locationsPair(RunDeepType.ASK_READY, onlyLast)).isNull();
        assertThat(RunsCostService.locationsPair(RunDeepType.ASK_READY, onlyPrior)).isNull();
        assertThat(RunsCostService.locationsPair(null, null)).isNull();
    }
}
