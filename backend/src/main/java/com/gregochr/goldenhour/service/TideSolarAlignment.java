package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.service.TideDayExtremes.DayTides;
import com.gregochr.goldenhour.service.TideDayExtremes.Point;

import java.util.Comparator;
import java.util.List;

/**
 * Where a day's tide extremes sit against its sunrise and sunset, and what a row says about it.
 *
 * <p>Every rule here answers the one question {@link TideRunBuilder}'s class Javadoc names: <em>does
 * a useful water land near a solar event?</em> The functions are pure and clock-free, so the run's
 * row, the roster tally and the per-event high waters all read the same arithmetic.
 */
final class TideSolarAlignment {

    private TideSolarAlignment() {
    }

    /**
     * A day's solar times and the water its row is about, computed once.
     *
     * <p>Exists so every field of the row is answered from the <em>same</em> arithmetic, rather than
     * several places each deciding which water a day is about — the class of split this builder has
     * already been bitten by twice.
     *
     * @param sunriseMinutes the day's sunrise, minutes past local midnight
     * @param sunsetMinutes  the day's sunset, minutes past local midnight
     * @param nearest        the extremum nearest a solar event, whatever its distance
     * @param inLight        that extremum when it falls inside the alignment window, else null
     */
    record DayGeometry(int sunriseMinutes, int sunsetMinutes, Point nearest, Point inLight) {
    }

    /**
     * The day's geometry for the given extrema and solar times.
     *
     * @param points         the day's extrema, sorted by clock time
     * @param sunriseMinutes the day's sunrise, minutes past local midnight
     * @param sunsetMinutes  the day's sunset, minutes past local midnight
     * @return the geometry every field of the row is derived from
     */
    static DayGeometry geometry(List<Point> points, int sunriseMinutes, int sunsetMinutes) {
        Point nearest = nearestSolar(points, sunriseMinutes, sunsetMinutes);
        return new DayGeometry(sunriseMinutes, sunsetMinutes, nearest,
                withinWindow(nearest, sunriseMinutes, sunsetMinutes));
    }

    /**
     * The water a day's row is about: the extremum nearest a solar event, when that water lands
     * inside the alignment window. Null when nothing of this day reaches the light.
     *
     * <p>Type-blind on purpose — see the class Javadoc. Whether a reader wants the high or the low
     * is not the moon's to decide, and the one question this row can actually answer is which water
     * the sun will be on.
     */
    static Point waterInTheLight(DayTides day, int sunriseMinutes, int sunsetMinutes) {
        return withinWindow(nearestSolar(day.points(), sunriseMinutes, sunsetMinutes),
                sunriseMinutes, sunsetMinutes);
    }

    /**
     * The given extremum if it falls inside the alignment window, otherwise null. Uses the same
     * {@link TideRunBuilder#ALIGNED_WINDOW_MINUTES} as {@code aligned} and as verdict rule 3, so one
     * question — <em>is this water near a solar event?</em> — keeps one answer across the whole row.
     */
    static Point withinWindow(Point point, int sunriseMinutes, int sunsetMinutes) {
        return point != null
                && Math.abs(signedGap(point.minutes(), sunriseMinutes, sunsetMinutes))
                        <= TideRunBuilder.ALIGNED_WINDOW_MINUTES
                ? point : null;
    }

    /**
     * The extremum sitting closest to either solar event, of whichever type, or null when the day
     * carries no extremes at all.
     *
     * <p><b>Ties break toward the earlier water, not toward a type.</b> {@code points} is sorted by
     * clock time and {@link java.util.stream.Stream#min} keeps the first minimum, so the rule is
     * deterministic without smuggling the old lunar-label preference back in as a tiebreak. Both
     * extremes can genuinely be in the light: they sit about 6h12 apart, and a deep-winter day is
     * short enough for a high water just after sunrise and a low water just before sunset.
     */
    static Point nearestSolar(List<Point> points, int sunriseMinutes, int sunsetMinutes) {
        return points.stream()
                .min(Comparator.comparingLong(
                        p -> Math.abs(signedGap(p.minutes(), sunriseMinutes, sunsetMinutes))))
                .orElse(null);
    }

    /**
     * The editorial line for the water that reached the light, or null when none did.
     *
     * <p>Keyed to the <b>water</b>, which is what both sentences were always describing. While the
     * run's lunar label picked the water, keying them to the label was indistinguishable from
     * keying them to the water; it stopped being so the moment the label stopped deciding.
     */
    static String phraseFor(Point inLight) {
        if (inLight == null) {
            return null;
        }
        return inLight.type() == TideExtremeType.HIGH
                ? TideRunBuilder.HIGH_WATER_PHRASE : TideRunBuilder.LOW_WATER_PHRASE;
    }

    /**
     * Minutes from the nearer solar event to the extremum — positive when the water comes after the
     * sun. Deliberately does not wrap midnight: both solar events sit inside the local day, so a
     * 23:50 low water is 2h31 after sunset, not five hours before the next morning's sunrise.
     */
    static long signedGap(int minutes, int sunriseMinutes, int sunsetMinutes) {
        long fromSunrise = minutes - (long) sunriseMinutes;
        long fromSunset = minutes - (long) sunsetMinutes;
        return Math.abs(fromSunrise) <= Math.abs(fromSunset) ? fromSunrise : fromSunset;
    }

    /** The solar event the extremum is measured against — the nearer of sunrise and sunset. */
    static String solarWord(int minutes, int sunriseMinutes, int sunsetMinutes) {
        return Math.abs(minutes - (long) sunriseMinutes) <= Math.abs(minutes - (long) sunsetMinutes)
                ? "sunrise" : "sunset";
    }

    /**
     * The plain-language alignment call for the water nearest the light — three forms, all of them
     * about the same point.
     *
     * <p>The run's peak day leads with its range and trades the clock time away; otherwise an
     * aligned day states its clock time and the exact gap, and an unaligned day places the water in
     * the day in words and measures it to the nearer event anyway. Nothing is lost by dropping a
     * clock time on the peak day: every extreme is labelled with its own on the chart directly
     * below, and the chart's own labels carry the full clause.
     *
     * <p><b>There is no longer a branch for "the other extremum".</b> There were three, added one at
     * a time as each previous rule was caught naming a water nobody could use, and they disagreed
     * about which point the row was about. The last of them existed only because a second, stricter
     * threshold guarded the more useful sentence — see {@link TideRunBuilder#ALIGNED_WINDOW_MINUTES}.
     * With one candidate water there is nothing left for those branches to arbitrate.
     *
     * <p>Kept under ~40 characters — the verdict column is 224px of monospace.
     */
    static String verdict(Point nearest, int sunriseMinutes, int sunsetMinutes,
            boolean aligned, boolean peak) {
        if (nearest == null) {
            return peak ? "peak range" : "no clear tide/sun alignment";
        }
        String label = nearest.type() == TideExtremeType.HIGH ? "HW" : "LW";
        long gap = signedGap(nearest.minutes(), sunriseMinutes, sunsetMinutes);
        String against = TideWording.offsetPhrase(
                gap, solarWord(nearest.minutes(), sunriseMinutes, sunsetMinutes));

        if (peak) {
            return "peak range · " + label + " " + against;
        }
        if (aligned) {
            return label + " " + TideWording.clock(nearest.minutes()) + " · " + against;
        }
        return label + " " + timeOfDay(nearest.minutes()) + " · " + against;
    }

    /** Places an unaligned extremum in the day without repeating its clock time. */
    static String timeOfDay(int minutes) {
        int hour = minutes / 60;
        if (hour < 5) {
            return "overnight";
        }
        if (hour < 8) {
            return "early morning";
        }
        if (hour < 11) {
            return "mid-morning";
        }
        if (hour < 14) {
            return "midday";
        }
        if (hour < 17) {
            return "afternoon";
        }
        if (hour < 20) {
            return "early evening";
        }
        if (hour < 23) {
            return "late evening";
        }
        return "overnight";
    }

    /**
     * The day's high water nearest ONE named solar event, or null when the day has no high water.
     *
     * <p>Its own helper, measuring to the one event it is given. {@link #nearestSolar} and
     * {@link #signedGap} measure to the <em>nearer</em> of the two events, so a midday water that is
     * nearest sunset but nearer sunrise would be worded against the wrong event; reusing them here
     * would print that. Ties go to the earlier water ({@code points} is sorted by clock time and the
     * comparison is strict).
     */
    static TideRunBuilder.EventWater highWaterAt(List<Point> points, int eventMinutes) {
        Point best = null;
        for (Point point : points) {
            if (point.type() != TideExtremeType.HIGH) {
                continue;
            }
            if (best == null || Math.abs(eventGap(point.minutes(), eventMinutes))
                    < Math.abs(eventGap(best.minutes(), eventMinutes))) {
                best = point;
            }
        }
        if (best == null) {
            return null;
        }
        long gap = eventGap(best.minutes(), eventMinutes);
        return new TideRunBuilder.EventWater(best.minutes(), gap,
                Math.abs(gap) <= TideRunBuilder.ALIGNED_WINDOW_MINUTES);
    }

    /**
     * Minutes from one named solar event to a water — positive when the water comes after the event.
     * Does not wrap midnight, for the same reason {@link #signedGap} does not.
     */
    private static long eventGap(int minutes, int eventMinutes) {
        return (long) minutes - eventMinutes;
    }
}
