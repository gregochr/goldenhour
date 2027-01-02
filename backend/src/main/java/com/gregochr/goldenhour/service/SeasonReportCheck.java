package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SeasonEntity;
import com.gregochr.goldenhour.model.SeasonRequest;

import java.time.LocalDate;
import java.time.MonthDay;
import java.util.Objects;
import java.util.OptionalInt;

/** Which "out" and "over" reports a save refuses. */
final class SeasonReportCheck {

    private SeasonReportCheck() {
    }

    /**
     * Refuses a report this request puts, or leaves, somewhere new. One already stored and untouched, with the usual
     * dates unchanged, never blocks another edit: {@link SeasonRules} ignores it if it is wrong.
     */
    static void require(SeasonRequest request, SeasonEntity stored, MonthDay start,
            MonthDay end) {
        boolean moved = stored == null || !request.startDay().equals(stored.getStartDay())
                || !request.endDay().equals(stored.getEndDay());
        boolean out = moved || !Objects.equals(request.outOn(), stored.getOutOn());
        boolean over = moved || !Objects.equals(request.overOn(), stored.getOverOn());
        OptionalInt outYear = reportYear(start, end, start, request.outOn());
        OptionalInt overYear = reportYear(start, end, end, request.overOn());
        refuseFar(out, request.outOn(), outYear, "out", "first");
        refuseFar(over, request.overOn(), overYear, "over", "last");
        if ((out || over) && outYear.isPresent() && outYear.equals(overYear)
                && request.overOn().isBefore(request.outOn())) {
            throw new IllegalArgumentException("It cannot be over before it was out");
        }
    }

    private static void refuseFar(boolean changed, LocalDate reported, OptionalInt year, String report,
            String day) {
        if (changed && reported != null && year.isEmpty()) {
            throw new IllegalArgumentException(tooFar(report, day));
        }
    }

    private static OptionalInt reportYear(MonthDay start, MonthDay end, MonthDay measured, LocalDate reported) {
        return reported == null ? OptionalInt.empty() : SeasonRules.reportYear(start, end, measured, reported);
    }

    private static String tooFar(String report, String day) {
        return "The \"" + report + "\" date is more than " + SeasonRules.MAX_REPORT_DAYS
                + " days from the season's usual " + day
                + " day. To move the season, change its dates instead and clear this one.";
    }
}
