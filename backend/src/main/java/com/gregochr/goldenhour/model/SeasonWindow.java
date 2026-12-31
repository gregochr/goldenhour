package com.gregochr.goldenhour.model;

import java.time.LocalDate;

/**
 * The dates a season is on in one year, both inclusive.
 *
 * @param start first day
 * @param end   last day
 */
public record SeasonWindow(LocalDate start, LocalDate end) {

    /**
     * Whether a date falls inside the window.
     *
     * @param date the date
     * @return true from start to end inclusive
     */
    public boolean contains(LocalDate date) {
        return !date.isBefore(start) && !date.isAfter(end);
    }
}
