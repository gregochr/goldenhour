package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.gregochr.goldenhour.entity.TargetType;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * What has changed for a plan: the body of {@code GET /api/user/plans/{date}/{type}/update}
 * ({@code docs/engineering/plan-a-shoot-plan.md} section 3). Null fields are written. Computed on each read.
 *
 * @param date             the event date
 * @param type             SUNRISE or SUNSET
 * @param baselineAt       when the comparison starts from
 * @param baselinePassed   whether that instant has come; nothing is compared before it
 * @param latestForecastAt the newest point of any place, or null
 * @param places           the places, in the order added
 * @param best             the ids at the highest star now; more than one is a tie
 * @param bestBefore       the same at the baseline
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record TripPlanUpdate(LocalDate date, TargetType type, Instant baselineAt, boolean baselinePassed,
        Instant latestForecastAt, List<Place> places, List<Long> best, List<Long> bestBefore) {

    /**
     * Copies the lists.
     *
     * @param date             the date
     * @param type             the type
     * @param baselineAt       the baseline
     * @param baselinePassed   whether it has passed
     * @param latestForecastAt the newest point
     * @param places           the places
     * @param best             the best now
     * @param bestBefore       the best then
     */
    public TripPlanUpdate {
        places = List.copyOf(places);
        best = List.copyOf(best);
        bestBefore = List.copyOf(bestBefore);
    }

    /** What the card shows for a place. */
    public enum State {
        /** A star rating. */
        RATED,
        /** No rating. */
        NOT_RATED,
        /** No rating: the weather looked poor. */
        STOOD_DOWN,
        /** The place is disabled or gone, or it could not be read. */
        UNAVAILABLE
    }

    /**
     * The state and star at the baseline.
     *
     * @param state the kind of answer
     * @param stars the star, null unless rated
     */
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Before(State state, Integer stars) {
    }

    /**
     * One place of the plan.
     *
     * @param locationId    the place
     * @param name          its name, or null when the place is gone
     * @param state         what the card shows now
     * @param stars         the star, null unless rated
     * @param tooChangeable true only when it is not rated because the weather was too changeable
     * @param before        at the baseline; null means nothing to compare, never "no change"
     * @param reason        why the star moved, only for exactly this change
     * @param latestAt      the newest point of this place's history, or null
     * @param fresh         whether that point is after a baseline that has passed
     * @param history       how this place's forecast has moved
     */
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Place(long locationId, String name, State state, Integer stars, boolean tooChangeable,
            Before before, String reason, Instant latestAt, boolean fresh, ForecastHistory history) {
    }
}
