package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.SeasonWindow;

import java.time.LocalDate;
import java.time.Month;
import java.time.MonthDay;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.time.format.TextStyle;
import java.util.Locale;
import java.util.Optional;
import java.util.OptionalInt;

/**
 * The date rules of a season, with no repository and no clock: reading a {@code MM-dd} day, merging one year's report
 * into the usual dates, and wording them.
 */
final class SeasonRules {

    /** The last day of a month that reads as "early". */
    private static final int LAST_EARLY_DAY = 9;

    /** The last day of a month that reads as "mid". */
    private static final int LAST_MID_DAY = 20;

    /** The furthest a report may be from the usual day it moves; further off, it is the dates that are wrong. */
    static final int MAX_REPORT_DAYS = 60;

    private static final DateTimeFormatter MONTH_DAY =
            DateTimeFormatter.ofPattern("MM-dd", Locale.UK).withResolverStyle(ResolverStyle.STRICT);

    private static final DateTimeFormatter DAY_AND_MONTH = DateTimeFormatter.ofPattern("d MMMM", Locale.UK);

    private SeasonRules() {
    }

    /**
     * Reads a real {@code MM-dd} day.
     *
     * @param value the text
     * @return the day, or empty when it is not one
     */
    static Optional<MonthDay> parseDay(String value) {
        if (value == null || value.length() != 5) {
            return Optional.empty();
        }
        try {
            return Optional.of(MonthDay.parse(value, MONTH_DAY));
        } catch (DateTimeParseException e) {
            return Optional.empty();
        }
    }

    /**
     * The year a report belongs to. A date inside the season's own usual dates belongs to that year. Otherwise it is
     * the year whose usual day is closest, so that an early report in late December belongs to January's season,
     * and a late "over" in January to December's; more than {@link #MAX_REPORT_DAYS} days from that day it belongs
     * to none, and is ignored.
     *
     * @param start    usual first day
     * @param end      usual last day, not before {@code start}
     * @param measured the usual day distance is measured from: {@code start} for "out", {@code end} for "over"
     * @param reported the day reported
     * @return the reported day's year, or the one before or after it; empty when the report is too far off
     */
    static OptionalInt reportYear(MonthDay start, MonthDay end, MonthDay measured, LocalDate reported) {
        int year = reported.getYear();
        if (!reported.isBefore(start.atYear(year)) && !reported.isAfter(end.atYear(year))) {
            return OptionalInt.of(year);
        }
        for (int other : new int[] {year - 1, year + 1}) {
            if (daysApart(measured.atYear(other), reported) < daysApart(measured.atYear(year), reported)) {
                year = other;
            }
        }
        return daysApart(measured.atYear(year), reported) > MAX_REPORT_DAYS
                ? OptionalInt.empty() : OptionalInt.of(year);
    }

    private static long daysApart(LocalDate a, LocalDate b) {
        return Math.abs(a.toEpochDay() - b.toEpochDay());
    }

    /**
     * The dates a season is on in one year, the year being that of its usual dates. A report applies only to the
     * year it belongs to ({@link #reportYear}): "out" moves the start, and "over" ends the season the day before. A
     * report of "out" after the usual end keeps the season's usual length from that day, within that day's year.
     * "29 February" reads as 28 February in other years.
     *
     * @param start  usual first day
     * @param end    usual last day, not before {@code start}
     * @param outOn  reported out, or null
     * @param overOn reported over, or null
     * @param year   the year asked about
     * @return the window, marked when "out" set its start, or empty when the report leaves no day on
     */
    static Optional<SeasonWindow> window(MonthDay start, MonthDay end, LocalDate outOn, LocalDate overOn,
            int year) {
        LocalDate usualFirst = start.atYear(year);
        LocalDate usualLast = end.atYear(year);
        boolean out = outOn != null && reportYear(start, end, start, outOn).equals(OptionalInt.of(year));
        LocalDate first = out ? outOn : usualFirst;
        LocalDate last = usualLast;
        if (first.isAfter(last)) {
            last = first.plusDays(usualLast.toEpochDay() - usualFirst.toEpochDay());
            LocalDate yearEnd = LocalDate.of(first.getYear(), Month.DECEMBER, 31);
            last = last.isAfter(yearEnd) ? yearEnd : last;
        }
        if (overOn != null && reportYear(start, end, end, overOn).equals(OptionalInt.of(year))) {
            last = overOn.minusDays(1);
        }
        return last.isBefore(first) ? Optional.empty() : Optional.of(new SeasonWindow(first, last, out));
    }

    /**
     * The usual dates in words: thirds of a month ("Mid-August to mid-September"), or whole months when the dates
     * cover them exactly ("June", "June to August").
     *
     * @param start usual first day
     * @param end   usual last day
     * @return the wording
     */
    static String when(MonthDay start, MonthDay end) {
        boolean wholeMonths = start.getDayOfMonth() == 1
                && (end.getDayOfMonth() == end.getMonth().maxLength()
                || (end.getMonth() == Month.FEBRUARY && end.getDayOfMonth() == 28));
        if (wholeMonths) {
            return start.getMonth() == end.getMonth()
                    ? month(start) : month(start) + " to " + month(end);
        }
        String from = part(start);
        String to = part(end);
        String fromText = capitalise(from) + month(start);
        if (from.equals(to) && start.getMonth() == end.getMonth()) {
            return fromText;
        }
        return fromText + " to " + to + month(end);
    }

    /**
     * The report in words. "This year" is said only while it is still that year.
     *
     * @param outOn the day reported
     * @param today the day it is read
     * @return e.g. "Began on 4 August this year", or "Began on 28 December" read in January
     */
    static String beganOn(LocalDate outOn, LocalDate today) {
        return "Began on " + DAY_AND_MONTH.format(outOn) + (outOn.getYear() == today.getYear() ? " this year" : "");
    }

    private static String month(MonthDay day) {
        return day.getMonth().getDisplayName(TextStyle.FULL, Locale.UK);
    }

    private static String part(MonthDay day) {
        if (day.getDayOfMonth() <= LAST_EARLY_DAY) {
            return "early ";
        }
        return day.getDayOfMonth() <= LAST_MID_DAY ? "mid-" : "late ";
    }

    private static String capitalise(String text) {
        return Character.toUpperCase(text.charAt(0)) + text.substring(1);
    }
}
