package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.ForecastHistory.Move;
import com.gregochr.goldenhour.model.ForecastHistory.Point;
import com.gregochr.goldenhour.model.TripPlanUpdate;
import com.gregochr.goldenhour.model.TripPlanUpdate.Before;
import com.gregochr.goldenhour.model.TripPlanUpdate.Place;
import com.gregochr.goldenhour.model.TripPlanUpdate.State;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.function.Function;

/**
 * Compares a plan's places now with how they stood at the baseline
 * ({@code docs/engineering/plan-a-shoot-plan.md} section 3). Reads nothing; the only input besides its
 * arguments is the clock.
 *
 * <p>The baseline is 22:00 UK the evening before a sunrise (after the evening update) and 09:00 UK the same day
 * for a sunset.
 */
@Component
public class TripPlanComparison {

    private static final ZoneId LONDON = ZoneId.of("Europe/London");

    private static final LocalTime SUNRISE_BASELINE = LocalTime.of(22, 0);

    private static final LocalTime SUNSET_BASELINE = LocalTime.of(9, 0);

    private final Clock clock;

    /**
     * Creates the comparison.
     *
     * @param clock supplies "now"
     */
    public TripPlanComparison(Clock clock) {
        this.clock = clock;
    }

    /**
     * One place as it was read.
     *
     * @param locationId    the place
     * @param name          its name, or null
     * @param state         what the card shows now
     * @param stars         the star, null unless rated
     * @param history       how it moved
     * @param tooChangeable whether it is not rated because the weather was too changeable
     */
    record Reading(long locationId, String name, State state, Integer stars, ForecastHistory history,
            boolean tooChangeable) {
    }

    /**
     * The instant a window is compared from.
     *
     * @param date the event date
     * @param type SUNRISE or SUNSET
     * @return the baseline
     */
    static Instant baselineAt(LocalDate date, TargetType type) {
        ZonedDateTime at = type == TargetType.SUNRISE
                ? date.minusDays(1).atTime(SUNRISE_BASELINE).atZone(LONDON)
                : date.atTime(SUNSET_BASELINE).atZone(LONDON);
        return at.toInstant();
    }

    /**
     * The update for a plan.
     *
     * @param date     the event date
     * @param type     SUNRISE or SUNSET
     * @param readings the places, in the order added
     * @return the update
     */
    TripPlanUpdate compare(LocalDate date, TargetType type, List<Reading> readings) {
        Instant baseline = baselineAt(date, type);
        boolean passed = !clock.instant().isBefore(baseline);
        List<Place> places = readings.stream().map(r -> place(r, baseline, passed)).toList();
        Instant latest = places.stream().map(Place::latestAt).filter(Objects::nonNull)
                .max(Comparator.naturalOrder()).orElse(null);
        // A place that led at the baseline and has since gone must not let another be called "still" best.
        boolean anyGone = places.stream().anyMatch(p -> p.state() == State.UNAVAILABLE);
        List<Long> bestBefore = anyGone ? List.of()
                : best(places, p -> p.before() == null ? null : p.before().stars());
        return new TripPlanUpdate(date, type, baseline, passed, latest, places,
                best(places, p -> p.state() == State.RATED ? p.stars() : null), bestBefore);
    }

    private static Place place(Reading reading, Instant baseline, boolean passed) {
        List<Point> points = reading.history().points();
        Point last = points.isEmpty() ? null : points.getLast();
        Instant latestAt = last == null ? null : last.at();
        Before before = passed ? before(points, baseline) : null;
        return new Place(reading.locationId(), reading.name(), reading.state(), reading.stars(),
                reading.tooChangeable(), before, reason(reading, before), latestAt,
                passed && latestAt != null && latestAt.isAfter(baseline), reading.history());
    }

    /** The last thing shown at or before the baseline, or null. */
    private static Before before(List<Point> points, Instant baseline) {
        for (int i = points.size() - 1; i >= 0; i--) {
            Point point = points.get(i);
            if (!point.at().isAfter(baseline)) {
                return new Before(State.valueOf(point.state().name()), point.stars());
            }
        }
        return null;
    }

    /** The history's reason, only when its move is exactly the change from before to now. */
    private static String reason(Reading reading, Before before) {
        Move move = reading.history().move();
        if (before == null || move == null || before.stars() == null || reading.stars() == null
                || move.from() != before.stars() || move.to() != reading.stars()) {
            return null;
        }
        return reading.history().reason();
    }

    /** The ids at the highest star; a place with no star is not in the running. */
    private static List<Long> best(List<Place> places, Function<Place, Integer> stars) {
        List<Long> ids = new ArrayList<>();
        int top = 0;
        for (Place place : places) {
            Integer star = stars.apply(place);
            if (star == null) {
                continue;
            }
            if (star > top) {
                ids.clear();
                top = star;
            }
            if (star == top) {
                ids.add(place.locationId());
            }
        }
        return ids;
    }
}
