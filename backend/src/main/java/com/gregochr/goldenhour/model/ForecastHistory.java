package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.Instant;
import java.util.List;

/**
 * How one slot's forecast has moved: the body of {@code GET /api/forecast/history}
 * ({@code docs/engineering/forecast-moved-plan.md} section 3).
 *
 * <p>Null fields are written, not omitted. With no points, {@code move} and {@code reason} are null.
 * {@code tooChangeable} stands on its own: a place never rated has no points, and it can still be true.
 *
 * @param points what the reader could have seen for the slot, oldest first
 * @param move   the last change of star, or null when there has been none
 * @param reason why the star moved, or null when there is no honest reason to give
 * @param tooChangeable true when the slot is not rated now, the newest stability skip was for changeable
 *                      weather two or three days ahead, and nothing has been sent to Claude since
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record ForecastHistory(List<Point> points, Move move, String reason, boolean tooChangeable) {

    /** A slot with nothing to show. */
    public static final ForecastHistory EMPTY = new ForecastHistory(List.of(), null, null);

    /**
     * Copies the points so the record cannot be changed after it is built.
     *
     * @param points        the points
     * @param move          the move, or null
     * @param reason        the reason, or null
     * @param tooChangeable whether it is not rated because the weather was too changeable
     */
    public ForecastHistory {
        points = List.copyOf(points);
    }

    /**
     * A history that says nothing about changeable weather.
     *
     * @param points the points
     * @param move   the move, or null
     * @param reason the reason, or null
     */
    public ForecastHistory(List<Point> points, Move move, String reason) {
        this(points, move, reason, false);
    }

    /**
     * This history with the changeable-weather answer set.
     *
     * @param value the answer
     * @return a copy carrying it, or this history where nothing changes
     */
    public ForecastHistory withTooChangeable(boolean value) {
        return value == tooChangeable ? this : new ForecastHistory(points, move, reason, value);
    }

    /** What the card showed at one instant. */
    public enum State {
        /** A star rating. */
        RATED,
        /** No rating: the forecast was not run or was withdrawn as too far from settled. */
        NOT_RATED,
        /** No rating: the weather looked poor. */
        STOOD_DOWN
    }

    /**
     * One thing the reader could have seen.
     *
     * @param at            when it became visible
     * @param state         what kind of answer it was
     * @param stars         the star rating, null unless the state is {@link State#RATED}
     * @param tooChangeable true only for a {@link State#NOT_RATED} skip two or three days ahead
     */
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Point(Instant at, State state, Integer stars, boolean tooChangeable) {
    }

    /**
     * The last change of star.
     *
     * @param from      the star before
     * @param to        the star after
     * @param at        when the new star first appeared
     * @param acrossGap true when the slot was not rated or stood down somewhere between the two
     */
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public record Move(int from, int to, Instant at, boolean acrossGap) {
    }
}
