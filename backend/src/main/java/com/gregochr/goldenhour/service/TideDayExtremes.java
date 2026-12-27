package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.OptionalDouble;

/**
 * Reduces one location's stored tide extrema to a single Europe/London civil day.
 *
 * <p>This is {@link TideRunBuilder}'s definition of a <em>drawable</em> day: one with at least one
 * high and one low water, from which a range and a curve can be derived. It lives apart from the
 * builder because that definition is the run's own (see {@link #rangeOn}, handed to
 * {@link TideRepresentativeSelector}) and is reused by the representative choice, the peak range,
 * the per-day ranges and the roster tally alike.
 */
final class TideDayExtremes {

    /** The civil day every run is cut against. */
    static final ZoneId LONDON = ZoneId.of("Europe/London");

    private TideDayExtremes() {
    }

    /** A day's extrema at one location, already reduced to local clock minutes. */
    record DayTides(List<Point> points, double high, double low) {

        double range() {
            return high - low;
        }
    }

    /** One extreme, as minutes past local midnight. */
    record Point(TideExtremeType type, int minutes, double heightMetres) {
    }

    /**
     * This builder's drawability and range probe, handed to the shared representative selector.
     *
     * <p>A run needs a chartable curve, which needs both a high and a low water in the local day —
     * exactly what {@link #dayTides} already decides. Supplying it as a probe rather than letting
     * the selector own the rule keeps the run's definition of "drawable" the run's own.
     *
     * @param extremes one location's stored extremes, or null when it has none
     * @param date     the local day to measure
     * @return the day's range in metres, or empty when the day cannot be drawn
     */
    static OptionalDouble rangeOn(List<TideExtremeEntity> extremes, LocalDate date) {
        DayTides day = dayTides(extremes, date);
        return day == null ? OptionalDouble.empty() : OptionalDouble.of(day.range());
    }

    /**
     * The biggest single-day range across the given dates, ignoring days that cannot be drawn.
     *
     * @param dates    the local days to measure
     * @param extremes one location's stored extremes, or null when it has none
     * @return the peak range in metres, or empty when no day is drawable
     */
    static OptionalDouble peakOf(List<LocalDate> dates, List<TideExtremeEntity> extremes) {
        return dates.stream()
                .map(date -> dayTides(extremes, date))
                .filter(Objects::nonNull)
                .mapToDouble(DayTides::range)
                .max();
    }

    /** Reduces one location's extrema to the given local day, or null when the day is incomplete. */
    static DayTides dayTides(List<TideExtremeEntity> extremes, LocalDate date) {
        if (extremes == null) {
            return null;
        }
        List<Point> points = new ArrayList<>();
        for (TideExtremeEntity extreme : extremes) {
            LocalDateTime local = extreme.getEventTime().atOffset(ZoneOffset.UTC)
                    .atZoneSameInstant(LONDON).toLocalDateTime();
            if (!local.toLocalDate().equals(date) || extreme.getHeightMetres() == null) {
                continue;
            }
            points.add(new Point(extreme.getType(), local.toLocalTime().toSecondOfDay() / 60,
                    extreme.getHeightMetres().doubleValue()));
        }
        points.sort(Comparator.comparingInt(Point::minutes));
        double high = points.stream().filter(p -> p.type() == TideExtremeType.HIGH)
                .mapToDouble(Point::heightMetres).max().orElse(Double.NaN);
        double low = points.stream().filter(p -> p.type() == TideExtremeType.LOW)
                .mapToDouble(Point::heightMetres).min().orElse(Double.NaN);
        // No high or no low means no derivable range and no drawable curve. Drop the day rather
        // than charting half a tide.
        return Double.isNaN(high) || Double.isNaN(low) ? null : new DayTides(points, high, low);
    }
}
