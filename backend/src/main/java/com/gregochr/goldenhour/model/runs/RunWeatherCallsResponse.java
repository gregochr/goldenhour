package com.gregochr.goldenhour.model.runs;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * The Operations Runs "Weather calls" view (open-meteo-savings-plan U1). Every day is a UTC day and every
 * figure is weighted Open-Meteo calls, worked out here so the client only renders.
 *
 * @param days              the range asked for
 * @param asOf              when the figures were read
 * @param dailyLimit        Open-Meteo's free daily allowance
 * @param usedToday         calls so far today
 * @param expectedByMidnight used today plus the usual cost of what has still to run; null without history
 * @param busiestDay        the largest full day in the range, or null
 * @param typicalDay        the median full day in the range, or null
 * @param limitReachedAt    today's first daily-limit refusal, or null when not reached
 * @param daily             one entry per day of the range, oldest first, today last
 * @param jobs              every source, most calls first
 */
public record RunWeatherCallsResponse(int days, Instant asOf, int dailyLimit, double usedToday,
        Double expectedByMidnight, DayTotal busiestDay, Double typicalDay, Instant limitReachedAt,
        List<Day> daily, List<Job> jobs) {

    /**
     * A day and its total.
     *
     * @param date          UTC day
     * @param weightedCalls the day's total
     */
    public record DayTotal(LocalDate date, double weightedCalls) {
    }

    /**
     * One day of the chart. A day with no count has null {@code total}, {@code groups} and {@code bySource},
     * never zero.
     *
     * @param date           UTC day
     * @param total          the day's calls, or null
     * @param partial        true for today and the first day ever counted
     * @param groups         calls per chart group ({@code overnight}, {@code afternoon}, {@code evening},
     *                       {@code night_snow_wildlife}, {@code other}), all five present, or null
     * @param bySource       calls per source key, only sources that made calls, or null
     * @param limitReachedAt that day's first daily-limit refusal, or null
     */
    public record Day(LocalDate date, Double total, boolean partial, Map<String, Double> groups,
            Map<String, Double> bySource, Instant limitReachedAt) {
    }

    /**
     * One row of the job table, over the range's full days.
     *
     * @param source      source key
     * @param label       name to show
     * @param callsPerDay mean calls per full day, or null when the range has no full day
     * @param share       this source's share of those days, 0 to 1, or null
     */
    public record Job(String source, String label, Double callsPerDay, Double share) {
    }
}
