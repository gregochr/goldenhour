package com.gregochr.goldenhour.service.runs;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

/**
 * The days the Cost trends view covers.
 *
 * @param days     how many days each period has
 * @param firstDay the first day of the prior period
 * @param splitDay the first day of the last period
 * @param lastDay  the last day shown
 */
record CostWindow(int days, LocalDate firstDay, LocalDate splitDay, LocalDate lastDay) {

    /**
     * The window of a rolling period: the {@code days} full days before today against the {@code days} before them.
     *
     * @param today the UK civil today
     * @param days  the period length
     * @return the window
     */
    static CostWindow rolling(LocalDate today, int days) {
        return new CostWindow(days, today.minusDays(2L * days), today.minusDays(days), today.minusDays(1));
    }

    /**
     * The window of the whole history: one period, from the earliest day (never later than yesterday).
     *
     * @param today    the UK civil today
     * @param earliest the earliest day with a run
     * @return the window
     */
    static CostWindow allTime(LocalDate today, LocalDate earliest) {
        LocalDate lastDay = today.minusDays(1);
        LocalDate firstDay = earliest.isAfter(lastDay) ? lastDay : earliest;
        return new CostWindow((int) ChronoUnit.DAYS.between(firstDay, lastDay) + 1, firstDay, firstDay, lastDay);
    }
}
