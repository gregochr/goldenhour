package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.model.runs.RunCostResponse;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostDay;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostTotals;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostType;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostVerdict;
import com.gregochr.goldenhour.model.runs.RunCostResponse.Direction;
import com.gregochr.goldenhour.model.runs.RunCostResponse.LocationsPair;
import com.gregochr.goldenhour.model.runs.RunCostResponse.SkyEvalShare;
import com.gregochr.goldenhour.model.runs.RunDeepType;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Builds the Runs "Cost trends" view: the spend of the last N full UK days against the N before them, by day and by
 * run type, and the verdict as structured fields.
 *
 * <p>Spend comes only from the stored run costs (a cycle's member job runs, every other job run, and the sky eval's
 * own cost), each priced with its own recorded rate, read through the shared {@link RunsLoader}: never from the API
 * call log, and never from the network. Today is left out because it is incomplete. A cost that is not known yet is
 * not counted as zero: it marks the day, type and total {@code costComplete: false}.
 */
@Service
public class RunsCostService {

    /** The period lengths that can be asked for, in days. */
    static final List<Integer> RANGES = List.of(7, 14, 30, 60, 90);

    /** The request value that asks for every day of the Runs history. */
    static final String ALL_TIME = "all";

    /** The period length used when none is asked for. */
    static final int DEFAULT_RANGE = 30;

    /** A total change of at least this many percent (up or down) is not "flat". */
    static final int VERDICT_PERCENT = 10;

    /** A run count that moved by less than this many percent is "as often as before". */
    static final int RUNS_PERCENT = 10;

    /** The sky eval's share of spend above which its sentence is served. */
    static final int SKY_EVAL_SHARE_PERCENT = 4;

    private static final double PERCENT = 100.0;
    private static final int FX_SCALE = 4;
    private static final int MULTIPLE_SCALE = 1;

    private final RunsLoader loader;
    private final RunsBounds bounds;

    /**
     * Constructs the service.
     *
     * @param loader loads the rows of both periods in one pass
     * @param bounds the UK civil today
     */
    RunsCostService(RunsLoader loader, RunsBounds bounds) {
        this.loader = loader;
        this.bounds = bounds;
    }

    /** What one type spent in the two periods. */
    static final class Tally {
        private final double[] gbp = new double[2];
        private final long[] micro = new long[2];
        private final int[] runs = new int[2];
        private final long[] locations = new long[2];
        private final int[] locationRuns = new int[2];
        private boolean complete = true;

        /**
         * Adds one run to a period.
         *
         * @param run    the run
         * @param period 0 for the prior period, 1 for the last
         */
        void add(DeepRun run, int period) {
            gbp[period] += run.costGbp();
            runs[period]++;
            if (run.costMicro() != null) {
                micro[period] += run.costMicro();
            }
            if (run.type() == RunDeepType.ASK_READY && run.locations() != null) {
                locations[period] += run.locations();
                locationRuns[period]++;
            }
            if (!run.costComplete()) {
                complete = false;
            }
        }

        /**
         * Pounds spent in a period.
         *
         * @param period 0 for the prior period, 1 for the last
         * @return the pounds
         */
        double gbp(int period) {
            return gbp[period];
        }

        /**
         * Micro-dollars spent in a period.
         *
         * @param period 0 for the prior period, 1 for the last
         * @return the micro-dollars
         */
        long micro(int period) {
            return micro[period];
        }

        /**
         * Runs in a period.
         *
         * @param period 0 for the prior period, 1 for the last
         * @return the count
         */
        int runs(int period) {
            return runs[period];
        }

        /**
         * Locations summed over the runs of a period that reported one.
         *
         * @param period 0 for the prior period, 1 for the last
         * @return the sum
         */
        long locations(int period) {
            return locations[period];
        }

        /**
         * Runs of a period that reported a location count.
         *
         * @param period 0 for the prior period, 1 for the last
         * @return the count
         */
        int locationRuns(int period) {
            return locationRuns[period];
        }

        /**
         * Whether every run added had a known cost.
         *
         * @return false once one run did not
         */
        boolean complete() {
            return complete;
        }
    }

    /**
     * What the loaded rows spent.
     *
     * @param perDay      pounds by civil day and type
     * @param dayComplete the days that hold a run with an unknown cost, mapped to false
     * @param tallies     each type's two periods
     */
    record Spend(Map<LocalDate, Map<RunDeepType, Double>> perDay, Map<LocalDate, Boolean> dayComplete,
            Map<RunDeepType, Tally> tallies) {

        /**
         * Pounds in the last period, over all types.
         *
         * @return the sum
         */
        double last() {
            return tallies.values().stream().mapToDouble(t -> t.gbp[1]).sum();
        }

        /**
         * Pounds in the prior period, over all types.
         *
         * @return the sum
         */
        double prior() {
            return tallies.values().stream().mapToDouble(t -> t.gbp[0]).sum();
        }

        /**
         * Micro-dollars in the last period, over all types.
         *
         * @return the sum
         */
        long lastMicro() {
            return tallies.values().stream().mapToLong(t -> t.micro[1]).sum();
        }

        /**
         * Whether every type's cost is known.
         *
         * @return false when any type has an unknown cost
         */
        boolean complete() {
            return tallies.values().stream().allMatch(t -> t.complete);
        }
    }

    /**
     * Serves the cost trends.
     *
     * @param requested the period length in days (7, 14, 30, 60 or 90), {@code all} (case-insensitive) for the whole
     *                  Runs history, or null for {@value #DEFAULT_RANGE}
     * @return the days, types, totals and verdict
     * @throws RunsRequestException if the value is none of those
     */
    public RunCostResponse cost(String requested) {
        boolean allTime = requested != null && ALL_TIME.equalsIgnoreCase(requested.trim());
        int n = allTime ? 0 : parseDays(requested);
        LocalDate today = bounds.today();
        CostWindow window = allTime ? CostWindow.allTime(today, bounds.earliestDay()) : CostWindow.rolling(today, n);
        Instant from = ForecastHorizon.ukDayStartUtc(window.firstDay()).toInstant(ZoneOffset.UTC);
        Instant to = ForecastHorizon.ukDayStartUtc(today).toInstant(ZoneOffset.UTC);
        RunsLoader.LoadedRuns loaded = loader.load(from, to);

        Spend spend = spend(loaded.rows(), window.splitDay());
        Map<RunDeepType, Tally> tallies = spend.tallies();
        List<CostDay> days = days(window, spend);
        List<CostType> types = tallies.entrySet().stream().map(e -> costType(e.getKey(), e.getValue()))
                .sorted(Comparator.comparing(CostType::deltaGbp).reversed()).toList();
        double last = spend.last();
        double prior = spend.prior();
        long lastMicro = spend.lastMicro();
        CostTotals totals = totals(spend, loaded.fx(), window);
        return new RunCostResponse(window.days(), window.firstDay(), window.lastDay(), allTime, days, types, totals,
                verdict(tallies, last, prior),
                new RunCostResponse.AppExact(last, prior, lastMicro, dayGbp(spend.perDay())));
    }

    static Spend spend(List<DeepRun> rows, LocalDate splitDay) {
        Map<LocalDate, Map<RunDeepType, Double>> perDay = new HashMap<>();
        Map<LocalDate, Boolean> dayComplete = new HashMap<>();
        Map<RunDeepType, Tally> tallies = new EnumMap<>(RunDeepType.class);
        for (DeepRun run : rows) {
            LocalDate date = ForecastHorizon.civilDate(run.startedAt());
            Map<RunDeepType, Double> types = perDay.computeIfAbsent(date, d -> new EnumMap<>(RunDeepType.class));
            types.merge(run.type(), run.costGbp(), Double::sum);
            if (!run.costComplete()) {
                dayComplete.put(date, false);
            }
            tallies.computeIfAbsent(run.type(), t -> new Tally()).add(run, date.isBefore(splitDay) ? 0 : 1);
        }
        return new Spend(perDay, dayComplete, tallies);
    }

    static List<CostDay> days(CostWindow window, Spend spend) {
        List<CostDay> days = new ArrayList<>();
        for (LocalDate d = window.firstDay(); !d.isAfter(window.lastDay()); d = d.plusDays(1)) {
            days.add(day(d, spend.perDay().getOrDefault(d, Map.of()), spend.dayComplete().getOrDefault(d, true)));
        }
        return days;
    }

    static CostTotals totals(Spend spend, RunFx fx, CostWindow window) {
        double last = spend.last();
        double prior = spend.prior();
        int n = window.days();
        return new CostTotals(RunFx.pence(last), RunFx.pence(prior), RunFx.pence(last - prior),
                percent(last, prior), RunFx.dollars(spend.lastMicro()),
                BigDecimal.valueOf(fx.rateOn(window.lastDay())).setScale(FX_SCALE, RoundingMode.HALF_UP),
                RunFx.pence(last / n), RunFx.pence(prior / n), spend.complete());
    }

    static Map<LocalDate, Double> dayGbp(Map<LocalDate, Map<RunDeepType, Double>> perDay) {
        Map<LocalDate, Double> dayGbp = new HashMap<>();
        perDay.forEach((d, m) -> dayGbp.put(d, m.values().stream().mapToDouble(Double::doubleValue).sum()));
        return dayGbp;
    }

    private static int parseDays(String requested) {
        if (requested == null) {
            return DEFAULT_RANGE;
        }
        try {
            int n = Integer.parseInt(requested.trim());
            if (RANGES.contains(n)) {
                return n;
            }
        } catch (NumberFormatException e) {
            // falls through to the same 400 as an unlisted number
        }
        throw new RunsRequestException("days must be one of " + RANGES + " or " + ALL_TIME);
    }

    private static CostDay day(LocalDate date, Map<RunDeepType, Double> spend, boolean complete) {
        Map<String, BigDecimal> byType = new LinkedHashMap<>();
        for (RunDeepType type : RunDeepType.values()) {
            byType.put(type.name(), RunFx.pence(spend.getOrDefault(type, 0.0)));
        }
        return new CostDay(date, byType, RunFx.pence(spend.values().stream().mapToDouble(Double::doubleValue).sum()),
                complete);
    }

    private static CostType costType(RunDeepType type, Tally t) {
        boolean ask = type == RunDeepType.ASK_READY;
        Integer perRun = perRunChange(t);
        return new CostType(type, type.label(), RunFx.pence(t.gbp[1]), RunFx.pence(t.gbp[0]),
                RunFx.pence(t.gbp[1] - t.gbp[0]), percent(t.gbp[1], t.gbp[0]), t.runs[1], t.runs[0],
                percent(t.runs[1], t.runs[0]), perRun, ask ? average(t, 1) : null, ask ? average(t, 0) : null,
                t.complete);
    }

    private static Integer average(Tally t, int period) {
        return t.locationRuns[period] == 0 ? null
                : (int) Math.round((double) t.locations[period] / t.locationRuns[period]);
    }

    private static Double perRunMultiple(Tally t) {
        return CostArithmetic.perRunMultiple(t.gbp[1], t.runs[1], t.gbp[0], t.runs[0]);
    }

    private static Integer perRunChange(Tally t) {
        Double multiple = perRunMultiple(t);
        return multiple == null ? null : (int) Math.round((multiple - 1) * PERCENT);
    }

    /**
     * The whole-percent change of a figure on a base.
     *
     * @param now  the figure
     * @param base the base
     * @return the signed change, or null when the base is zero or negative
     */
    static Integer percent(double now, double base) {
        return CostArithmetic.percent(now, base);
    }

    private static CostVerdict verdict(Map<RunDeepType, Tally> tallies, double last, double prior) {
        Integer pct = percent(last, prior);
        RunDeepType top = topMover(tallies);
        Tally topTally = top == null ? null : tallies.get(top);
        Double multiple = topTally == null ? null : perRunMultiple(topTally);
        return new CostVerdict(direction(pct), pct, top, top == null ? null : top.label(),
                topTally == null ? null : RunFx.pence(topTally.gbp[1] - topTally.gbp[0]),
                RunFx.pence(last - prior), asOften(topTally), scaledMultiple(multiple),
                locationsPair(top, topTally), skyEval(tallies.get(RunDeepType.SKY_EVAL), last));
    }

    static Direction direction(Integer pct) {
        return pct == null || Math.abs(pct) < VERDICT_PERCENT ? Direction.FLAT
                : pct > 0 ? Direction.UP : Direction.DOWN;
    }

    static RunDeepType topMover(Map<RunDeepType, Tally> tallies) {
        return tallies.entrySet().stream()
                .max(Comparator.comparingDouble(e -> Math.abs(e.getValue().gbp[1] - e.getValue().gbp[0])))
                .map(Map.Entry::getKey).orElse(null);
    }

    static boolean asOften(Tally topTally) {
        return topTally != null && (topTally.runs[0] == 0 && topTally.runs[1] == 0
                || percent(topTally.runs[1], topTally.runs[0]) != null
                && Math.abs(percent(topTally.runs[1], topTally.runs[0])) < RUNS_PERCENT);
    }

    static BigDecimal scaledMultiple(Double multiple) {
        return multiple == null ? null : BigDecimal.valueOf(multiple).setScale(MULTIPLE_SCALE, RoundingMode.HALF_UP);
    }

    static LocationsPair locationsPair(RunDeepType top, Tally topTally) {
        if (top == RunDeepType.ASK_READY && average(topTally, 1) != null && average(topTally, 0) != null) {
            return new LocationsPair(average(topTally, 1), average(topTally, 0));
        }
        return null;
    }

    private static SkyEvalShare skyEval(Tally sky, double last) {
        if (sky == null || last <= 0) {
            return null;
        }
        int share = (int) Math.round(sky.gbp[1] / last * PERCENT);
        if (sky.gbp[1] / last * PERCENT <= SKY_EVAL_SHARE_PERCENT) {
            return null;
        }
        return new SkyEvalShare(share, RunFx.pence(sky.gbp[1]), percent(sky.gbp[1], sky.gbp[0]));
    }
}
