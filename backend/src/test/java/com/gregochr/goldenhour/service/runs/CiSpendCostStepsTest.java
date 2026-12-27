package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.entity.CiSpendModelUsageEntity;
import com.gregochr.goldenhour.entity.CiSpendRunEntity;
import com.gregochr.goldenhour.model.runs.CiSuite;
import com.gregochr.goldenhour.model.runs.PromptTestRunRow;
import com.gregochr.goldenhour.model.runs.RunCostResponse;
import com.gregochr.goldenhour.model.runs.RunCostResponse.AppExact;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostCombined;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostDay;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostTestingDay;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostTotals;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins each named step of {@link CiSpendCostService#testing} and {@link CiSpendCostService#promptTestRuns} on exact
 * values, one case per branch, so the split of the two long methods into steps cannot change a figure.
 */
class CiSpendCostStepsTest {

    private static final LocalDate SPLIT = LocalDate.parse("2026-10-19");
    private static final String PREFIX = "https://github.com/gregochr/goldenhour/actions/runs/";

    private static CiSpendRunEntity row(String suite, String startedAt, String state, Long micro, Double rate) {
        CiSpendRunEntity r = new CiSpendRunEntity();
        r.setGithubRunId(9L);
        r.setRunAttempt(1);
        r.setSuite(suite);
        r.setStartedAt(Instant.parse(startedAt));
        r.setUsageState(state);
        r.setCostMicroDollars(micro);
        r.setExchangeRateGbpPerUsd(rate);
        return r;
    }

    private static CiSpendModelUsageEntity model(Long in, Long out, Long cacheRead) {
        CiSpendModelUsageEntity m = new CiSpendModelUsageEntity();
        m.setInputTokens(in);
        m.setOutputTokens(out);
        m.setCacheReadTokens(cacheRead);
        return m;
    }

    private static CiSpendRunEntity known(String suite, String startedAt, long micro) {
        return row(suite, startedAt, CiSpendRunEntity.STATE_KNOWN, micro, 0.5);
    }

    @Test
    @DisplayName("bucket: a run with a code that is no suite is skipped")
    void bucketSkipsUnknownSuite() {
        CiSpendCostService.Buckets b = CiSpendCostService.bucket(
                List.of(row("nope", "2026-10-25T10:00:00Z", CiSpendRunEntity.STATE_KNOWN, 1L, 0.5)), false, SPLIT);

        assertThat(b.tallies()).isEmpty();
        assertThat(b.perDay()).isEmpty();
        assertThat(b.lastMicro()).isZero();
    }

    @Test
    @DisplayName("bucket: priced runs split at the split day, pound by pound, micro-dollars only for the last period")
    void bucketSplitsPeriods() {
        CiSpendCostService.Buckets b = CiSpendCostService.bucket(List.of(
                known("sky", "2026-10-10T10:00:00Z", 2_000_000),
                known("sky", "2026-10-25T10:00:00Z", 4_000_000)), false, SPLIT);

        CiSpendCostService.SuiteSums sums = CiSpendCostService.SuiteSums.of(b.tallies());
        assertThat(sums.prior()).isEqualTo(1.0);
        assertThat(sums.last()).isEqualTo(2.0);
        assertThat(sums.priorRuns()).isEqualTo(1);
        assertThat(sums.lastRuns()).isEqualTo(1);
        assertThat(b.lastMicro()).isEqualTo(4_000_000.0);
        assertThat(b.perDay().get(LocalDate.parse("2026-10-25")).get(CiSuite.SKY)).isEqualTo(2.0);
    }

    @Test
    @DisplayName("bucket: all time puts every run in the last period, even before the split day")
    void bucketAllTime() {
        CiSpendCostService.Buckets b = CiSpendCostService.bucket(
                List.of(known("ask", "2026-10-10T10:00:00Z", 2_000_000)), true, SPLIT);

        CiSpendCostService.SuiteSums sums = CiSpendCostService.SuiteSums.of(b.tallies());
        assertThat(sums.last()).isEqualTo(1.0);
        assertThat(sums.prior()).isZero();
        assertThat(b.lastMicro()).isEqualTo(2_000_000.0);
    }

    @Test
    @DisplayName("bucket: an unpriced or unknown run counts as a run and an unknown, adds no spend, marks incomplete")
    void bucketUnpricedRun() {
        CiSpendCostService.Buckets b = CiSpendCostService.bucket(List.of(
                row("smoke", "2026-10-25T10:00:00Z", CiSpendRunEntity.STATE_UNKNOWN, null, null),
                row("smoke", "2026-10-26T10:00:00Z", CiSpendRunEntity.STATE_KNOWN, 5L, null)), false, SPLIT);

        CiSpendCostService.SuiteSums sums = CiSpendCostService.SuiteSums.of(b.tallies());
        assertThat(sums.lastRuns()).isEqualTo(2);
        assertThat(sums.unknown()).isEqualTo(2);
        assertThat(sums.last()).isZero();
        assertThat(b.lastMicro()).isZero();
        assertThat(b.perDay()).isEmpty();
        assertThat(sums.types().get(0).costComplete()).isFalse();
    }

    @Test
    @DisplayName("add: a priced prior-period run returns no last-period micro-dollars")
    void addPricedPrior() {
        CiSpendCostService.Tally t = new CiSpendCostService.Tally();

        double micro = CiSpendCostService.add(t, new HashMap<>(), known("sky", "2026-10-10T10:00:00Z", 7L),
                CiSuite.SKY, LocalDate.parse("2026-10-10"), 0);

        assertThat(micro).isZero();
    }

    @Test
    @DisplayName("suiteSums: suites with no runs are left out, the others appear in suite order with summed counts")
    void suiteSumsInSuiteOrder() {
        Map<CiSuite, CiSpendCostService.Tally> tallies = new EnumMap<>(CiSuite.class);
        for (String code : List.of("smoke", "sky")) {
            CiSpendCostService.Tally t = new CiSpendCostService.Tally();
            CiSpendCostService.add(t, new HashMap<>(), known(code, "2026-10-25T10:00:00Z", 1_000_000),
                    CiSuite.fromCode(code).orElseThrow(), LocalDate.parse("2026-10-25"), 1);
            tallies.put(CiSuite.fromCode(code).orElseThrow(), t);
        }

        CiSpendCostService.SuiteSums sums = CiSpendCostService.SuiteSums.of(tallies);

        assertThat(sums.types()).extracting(t -> t.suite()).containsExactly(CiSuite.SKY, CiSuite.SMOKE);
        assertThat(sums.last()).isEqualTo(1.0);
        assertThat(sums.lastRuns()).isEqualTo(2);
        assertThat(sums.priorRuns()).isZero();
        assertThat(sums.unknown()).isZero();
    }

    private static RunCostResponse app(AppExact exact, CostTotals totals, List<CostDay> days) {
        return new RunCostResponse(7, LocalDate.parse("2026-10-26"), LocalDate.parse("2026-11-01"), false, days,
                List.of(), totals, null, exact);
    }

    private static CostTotals totals(String last, String prior, String lastUsd) {
        return new CostTotals(new BigDecimal(last), new BigDecimal(prior), BigDecimal.ZERO, null,
                new BigDecimal(lastUsd), new BigDecimal("0.7900"), BigDecimal.ZERO, BigDecimal.ZERO, true);
    }

    @Test
    @DisplayName("appByDay: a response with exact figures takes each day from them, zero when a day is missing")
    void appByDayFromExact() {
        LocalDate d1 = LocalDate.parse("2026-10-30");
        LocalDate d2 = LocalDate.parse("2026-10-31");
        List<CostDay> days = List.of(new CostDay(d1, Map.of(), new BigDecimal("9.99"), true),
                new CostDay(d2, Map.of(), new BigDecimal("9.99"), true));
        AppExact exact = new AppExact(0, 0, 0, Map.of(d1, 1.2345));

        Map<LocalDate, Double> byDay = CiSpendCostService.appByDay(app(exact, totals("0", "0", "0"), days), exact);

        assertThat(byDay).containsOnly(Map.entry(d1, 1.2345), Map.entry(d2, 0.0));
    }

    @Test
    @DisplayName("appByDay: a response without exact figures takes each day's rounded total")
    void appByDayFromRounded() {
        LocalDate d1 = LocalDate.parse("2026-10-30");
        List<CostDay> days = List.of(new CostDay(d1, Map.of(), new BigDecimal("9.99"), true));

        Map<LocalDate, Double> byDay = CiSpendCostService.appByDay(app(null, totals("0", "0", "0"), days), null);

        assertThat(byDay).containsOnly(Map.entry(d1, 9.99));
    }

    @Test
    @DisplayName("days: every day is present, a day with no spend is zero, the app total is added to testing's")
    void daysCoverTheWindow() {
        LocalDate d1 = LocalDate.parse("2026-10-30");
        LocalDate d2 = LocalDate.parse("2026-10-31");

        List<CostTestingDay> days = CiSpendCostService.days(d1, d2,
                Map.of(d1, new EnumMap<>(Map.of(CiSuite.SKY, 0.5))), Map.of(d1, 1.0));

        assertThat(days).extracting(CostTestingDay::date).containsExactly(d1, d2);
        assertThat(days.get(0).totalGbp()).isEqualTo(new BigDecimal("0.50"));
        assertThat(days.get(0).appPlusTestingGbp()).isEqualTo(new BigDecimal("1.50"));
        assertThat(days.get(1).totalGbp()).isEqualTo(new BigDecimal("0.00"));
        assertThat(days.get(1).appPlusTestingGbp()).isEqualTo(new BigDecimal("0.00"));
    }

    @Test
    @DisplayName("combined: with exact app figures, pounds and dollars are summed unrounded then rounded once")
    void combinedFromExact() {
        AppExact exact = new AppExact(1.004, 2.004, 1_004_000L, Map.of());

        CostCombined c = CiSpendCostService.combined(app(exact, totals("9", "9", "9"), List.of()), 0.004, 0.004,
                1_004_000.0, new BigDecimal("1.00"));

        assertThat(c.lastGbp()).isEqualTo(new BigDecimal("1.01"));
        assertThat(c.priorGbp()).isEqualTo(new BigDecimal("2.01"));
        assertThat(c.deltaGbp()).isEqualTo(new BigDecimal("-1.00"));
        assertThat(c.lastUsd()).isEqualTo(new BigDecimal("2.01"));
    }

    @Test
    @DisplayName("combined: without exact figures it adds the rounded app totals, and dollars to dollars")
    void combinedFromRounded() {
        CostCombined c = CiSpendCostService.combined(app(null, totals("1.50", "2.50", "3.00"), List.of()), 0.25,
                0.5, 500_000.0, new BigDecimal("0.50"));

        assertThat(c.lastGbp()).isEqualTo(new BigDecimal("1.75"));
        assertThat(c.priorGbp()).isEqualTo(new BigDecimal("3.00"));
        assertThat(c.deltaGbp()).isEqualTo(new BigDecimal("-1.25"));
        assertThat(c.lastUsd()).isEqualTo(new BigDecimal("3.50"));
    }

    @Test
    @DisplayName("tokenUse: an UNKNOWN run, or a run with no model rows, has no token figures")
    void tokenUseAbsent() {
        CiSpendRunEntity unknown = row("sky", "2026-11-01T10:00:00Z", CiSpendRunEntity.STATE_UNKNOWN, null, null);
        CiSpendRunEntity noModels = known("sky", "2026-11-01T10:00:00Z", 1L);

        assertThat(CiSpendCostService.tokenUse(unknown))
                .isEqualTo(new CiSpendCostService.TokenUse(null, null, null, null));
        assertThat(CiSpendCostService.tokenUse(noModels))
                .isEqualTo(new CiSpendCostService.TokenUse(null, null, null, null));
    }

    @Test
    @DisplayName("tokenUse: model rows are summed (a null count is zero) and the input total is input plus cached")
    void tokenUseSums() {
        CiSpendRunEntity r = known("sky", "2026-11-01T10:00:00Z", 1L);
        r.addModel(model(100L, 10L, 300L));
        r.addModel(model(null, 5L, null));

        assertThat(CiSpendCostService.tokenUse(r)).isEqualTo(new CiSpendCostService.TokenUse(100L, 15L, 300L, 400L));
    }

    @Test
    @DisplayName("cachedPercent: no input total or a zero one has no percentage, otherwise cached over total rounded")
    void cachedPercentCases() {
        assertThat(CiSpendCostService.cachedPercent(null, null)).isNull();
        assertThat(CiSpendCostService.cachedPercent(0L, 0L)).isNull();
        assertThat(CiSpendCostService.cachedPercent(300L, 400L)).isEqualTo(75);
        assertThat(CiSpendCostService.cachedPercent(1L, 3L)).isEqualTo(33);
        assertThat(CiSpendCostService.cachedPercent(0L, 5L)).isZero();
    }

    @Test
    @DisplayName("reportedState: KNOWN with no rate reads UNPRICED, a priced KNOWN row and other states are unchanged")
    void reportedStateCases() {
        CiSpendRunEntity known = known("sky", "2026-11-01T10:00:00Z", 1L);
        CiSpendRunEntity unknown = row("sky", "2026-11-01T10:00:00Z", CiSpendRunEntity.STATE_UNKNOWN, null, null);

        assertThat(CiSpendCostService.reportedState(known, false)).isEqualTo(CiSpendRunEntity.STATE_UNPRICED);
        assertThat(CiSpendCostService.reportedState(known, true)).isEqualTo(CiSpendRunEntity.STATE_KNOWN);
        assertThat(CiSpendCostService.reportedState(unknown, false)).isEqualTo(CiSpendRunEntity.STATE_UNKNOWN);
    }

    @Test
    @DisplayName("runUrl: only a link under the configured repository is served; no link or another repository is null")
    void runUrlCases() {
        CiSpendRunEntity r = known("sky", "2026-11-01T10:00:00Z", 1L);

        assertThat(CiSpendCostService.runUrl(r, PREFIX)).isNull();
        r.setHtmlUrl(PREFIX + "9/attempts/1");
        assertThat(CiSpendCostService.runUrl(r, PREFIX)).isEqualTo(PREFIX + "9/attempts/1");
        r.setHtmlUrl("https://github.com/other/repo/actions/runs/9");
        assertThat(CiSpendCostService.runUrl(r, PREFIX)).isNull();
    }

    @Test
    @DisplayName("promptTestRun: a priced run carries its tokens, pence, dollars and cached percent")
    void promptTestRunPriced() {
        CiSpendRunEntity r = known("ask", "2026-11-01T10:00:00Z", 2_000_000L);
        r.setHtmlUrl(PREFIX + "9/attempts/1");
        r.addModel(model(100L, 10L, 300L));

        PromptTestRunRow out = CiSpendCostService.promptTestRun(r, CiSuite.ASK, PREFIX);

        assertThat(out.suite()).isEqualTo(CiSuite.ASK);
        assertThat(out.htmlUrl()).isEqualTo(PREFIX + "9/attempts/1");
        assertThat(out.input()).isEqualTo(100L);
        assertThat(out.output()).isEqualTo(10L);
        assertThat(out.cacheRead()).isEqualTo(300L);
        assertThat(out.inputTotal()).isEqualTo(400L);
        assertThat(out.cachedPercent()).isEqualTo(75);
        assertThat(out.costGbp()).isEqualTo(new BigDecimal("1.00"));
        assertThat(out.costUsd()).isEqualTo(new BigDecimal("2.00"));
        assertThat(out.usageState()).isEqualTo(CiSpendRunEntity.STATE_KNOWN);
    }

    @Test
    @DisplayName("promptTestRun: an unknown run has no cost, no tokens and no percent")
    void promptTestRunUnknown() {
        CiSpendRunEntity r = row("sky", "2026-11-01T10:00:00Z", CiSpendRunEntity.STATE_UNKNOWN, null, null);

        PromptTestRunRow out = CiSpendCostService.promptTestRun(r, CiSuite.SKY, PREFIX);

        assertThat(out.costGbp()).isNull();
        assertThat(out.costUsd()).isNull();
        assertThat(out.input()).isNull();
        assertThat(out.inputTotal()).isNull();
        assertThat(out.cachedPercent()).isNull();
        assertThat(out.usageState()).isEqualTo(CiSpendRunEntity.STATE_UNKNOWN);
    }

    @Test
    @DisplayName("promptTestRun: a KNOWN run with no rate has no cost and reads UNPRICED but keeps its tokens")
    void promptTestRunKnownWithoutRate() {
        CiSpendRunEntity r = row("sky", "2026-11-01T10:00:00Z", CiSpendRunEntity.STATE_KNOWN, 1_000_000L, null);
        r.addModel(model(5L, 1L, 0L));

        PromptTestRunRow out = CiSpendCostService.promptTestRun(r, CiSuite.SKY, PREFIX);

        assertThat(out.costGbp()).isNull();
        assertThat(out.usageState()).isEqualTo(CiSpendRunEntity.STATE_UNPRICED);
        assertThat(out.input()).isEqualTo(5L);
        assertThat(out.cachedPercent()).isZero();
    }
}
