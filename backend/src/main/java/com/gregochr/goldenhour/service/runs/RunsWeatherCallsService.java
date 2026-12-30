package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.model.runs.RunWeatherCallsResponse;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import com.gregochr.goldenhour.service.OpenMeteoUsageStore;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Builds the Weather calls view from {@link OpenMeteoUsageStore}'s figures.
 *
 * <p><b>Full days</b> are the days with a count that are after the first day ever counted and before today.
 * Typical (median), busiest and the job table use only these.
 *
 * <p><b>Expected by midnight</b> is deliberately on the high side. Over the full days of the last
 * {@value #HISTORY_DAYS} days, the usual cost of each source is the median of its daily totals (zero on a day
 * it made none). For each source, what has still to run is that usual cost less what it has used today, never
 * below zero; expected is used today plus the sum. So a job that ran cheaper than usual still leaves its
 * shortfall, and a job part-way through, or one with later runs today, is counted in full. With fewer than
 * {@value #MIN_HISTORY_DAYS} full days there is no figure.
 */
@Service
public class RunsWeatherCallsService {

    /** Days of history behind "expected by midnight". */
    static final int HISTORY_DAYS = 14;

    /** Full days needed before "expected by midnight" is served. */
    static final int MIN_HISTORY_DAYS = 3;

    private static final Set<Integer> RANGES = Set.of(14, 30, 60);
    private static final int DEFAULT_RANGE = 30;
    private static final String NIGHT_GROUP = "night_snow_wildlife";

    private final OpenMeteoUsageStore store;
    private final Clock clock;

    /**
     * Creates the service.
     *
     * @param store the stored and buffered counts
     * @param clock time source, read in UTC
     */
    public RunsWeatherCallsService(OpenMeteoUsageStore store, Clock clock) {
        this.store = store;
        this.clock = clock;
    }

    /**
     * The view.
     *
     * @param daysParam 14, 30 (default when null or blank) or 60
     * @return the figures
     * @throws RunsRequestException for any other value
     */
    public RunWeatherCallsResponse weatherCalls(String daysParam) {
        int days = parseDays(daysParam);
        LocalDate today = LocalDate.now(clock.withZone(ZoneOffset.UTC));
        LocalDate from = today.minusDays(Math.max(days - 1, HISTORY_DAYS));
        OpenMeteoUsageStore.Figures figures = store.read(from);

        LocalDate rangeStart = today.minusDays(days - 1L);
        List<LocalDate> fullDays = fullDays(figures, rangeStart, today);
        Map<String, Double> todayBySource = figures.totals().getOrDefault(today, Map.of());
        double usedToday = sum(todayBySource);

        RunWeatherCallsResponse.DayTotal busiest = fullDays.stream()
                .map(d -> new RunWeatherCallsResponse.DayTotal(d, round(sum(figures.totals().get(d)))))
                .max(Comparator.comparingDouble(RunWeatherCallsResponse.DayTotal::weightedCalls))
                .orElse(null);
        Double typical = fullDays.isEmpty() ? null
                : round(median(fullDays.stream().map(d -> sum(figures.totals().get(d))).toList()));

        return new RunWeatherCallsResponse(days, clock.instant(), OpenMeteoClient.OPEN_METEO_DAILY_LIMIT,
                round(usedToday), expected(figures, today, todayBySource, usedToday), busiest, typical,
                figures.refusedAt().get(today), daily(figures, rangeStart, today), jobs(figures, fullDays));
    }

    private static int parseDays(String daysParam) {
        if (daysParam == null || daysParam.isBlank()) {
            return DEFAULT_RANGE;
        }
        try {
            int days = Integer.parseInt(daysParam.trim());
            if (RANGES.contains(days)) {
                return days;
            }
        } catch (NumberFormatException e) {
            // Falls through to the refusal.
        }
        throw new RunsRequestException("days must be one of 14, 30 or 60");
    }

    private static List<LocalDate> fullDays(OpenMeteoUsageStore.Figures figures, LocalDate from, LocalDate today) {
        return figures.totals().keySet().stream()
                .filter(d -> !d.isBefore(from) && d.isBefore(today))
                .filter(d -> figures.firstDay() != null && d.isAfter(figures.firstDay()))
                .sorted()
                .toList();
    }

    private static Double expected(OpenMeteoUsageStore.Figures figures, LocalDate today,
            Map<String, Double> todayBySource, double usedToday) {
        List<LocalDate> history = fullDays(figures, today.minusDays(HISTORY_DAYS), today);
        if (history.size() < MIN_HISTORY_DAYS) {
            return null;
        }
        double expected = usedToday;
        for (OpenMeteoSource source : OpenMeteoSource.values()) {
            double usual = median(history.stream()
                    .map(d -> figures.totals().get(d).getOrDefault(source.key(), 0.0))
                    .toList());
            expected += Math.max(0.0, usual - todayBySource.getOrDefault(source.key(), 0.0));
        }
        return round(expected);
    }

    private static List<RunWeatherCallsResponse.Day> daily(OpenMeteoUsageStore.Figures figures, LocalDate from,
            LocalDate today) {
        List<RunWeatherCallsResponse.Day> daily = new ArrayList<>();
        for (LocalDate date = from; !date.isAfter(today); date = date.plusDays(1)) {
            Map<String, Double> bySource = figures.totals().get(date);
            boolean partial = date.equals(today) || date.equals(figures.firstDay());
            if (bySource == null) {
                daily.add(new RunWeatherCallsResponse.Day(date, null, partial, null, null,
                        figures.refusedAt().get(date)));
                continue;
            }
            Map<String, Double> rounded = new LinkedHashMap<>();
            Map<String, Double> groups = new LinkedHashMap<>();
            for (String group : List.of("overnight", "afternoon", "evening", NIGHT_GROUP, "other")) {
                groups.put(group, 0.0);
            }
            for (OpenMeteoSource source : OpenMeteoSource.values()) {
                Double calls = bySource.get(source.key());
                if (calls != null) {
                    rounded.put(source.key(), round(calls));
                    groups.merge(group(source), calls, Double::sum);
                }
            }
            groups.replaceAll((group, calls) -> round(calls));
            daily.add(new RunWeatherCallsResponse.Day(date, round(sum(bySource)), partial, groups, rounded,
                    figures.refusedAt().get(date)));
        }
        return daily;
    }

    private static String group(OpenMeteoSource source) {
        return switch (source) {
            case OVERNIGHT, AFTERNOON, EVENING -> source.key();
            case ASTRO, SNOW, WILDLIFE -> NIGHT_GROUP;
            case BRIEFING, ADMIN_RUN, AURORA, OTHER -> "other";
        };
    }

    private static List<RunWeatherCallsResponse.Job> jobs(OpenMeteoUsageStore.Figures figures,
            List<LocalDate> fullDays) {
        double all = fullDays.stream().mapToDouble(d -> sum(figures.totals().get(d))).sum();
        List<RunWeatherCallsResponse.Job> jobs = new ArrayList<>();
        for (OpenMeteoSource source : OpenMeteoSource.values()) {
            double total = fullDays.stream()
                    .mapToDouble(d -> figures.totals().get(d).getOrDefault(source.key(), 0.0))
                    .sum();
            jobs.add(new RunWeatherCallsResponse.Job(source.key(), source.label(),
                    fullDays.isEmpty() ? null : round(total / fullDays.size()),
                    all > 0 ? total / all : null));
        }
        jobs.sort(Comparator.comparingDouble(
                (RunWeatherCallsResponse.Job j) -> j.callsPerDay() == null ? 0.0 : j.callsPerDay()).reversed());
        return jobs;
    }

    private static double sum(Map<String, Double> bySource) {
        return bySource.values().stream().mapToDouble(Double::doubleValue).sum();
    }

    private static double median(List<Double> values) {
        List<Double> sorted = values.stream().sorted().toList();
        int middle = sorted.size() / 2;
        return sorted.size() % 2 == 1 ? sorted.get(middle) : (sorted.get(middle - 1) + sorted.get(middle)) / 2;
    }

    private static double round(double value) {
        return Math.round(value * 10) / 10.0;
    }
}
