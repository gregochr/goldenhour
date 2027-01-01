package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.BatchState;
import com.gregochr.goldenhour.entity.DirectionalCloudDetails;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.ForecastHistory.Move;
import com.gregochr.goldenhour.model.ForecastHistory.Point;
import com.gregochr.goldenhour.model.ForecastHistory.State;
import com.gregochr.goldenhour.model.StabilitySkip;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * Turns one slot's stored rows and stability skips into its history. Pure: no reads and no clock
 * ({@code docs/engineering/forecast-moved-plan.md} section 3).
 *
 * <p>The last point is always what the card shows ({@link Served}). Where the stored rows disagree,
 * the served state is added at its own instant, after dropping any stored point that is not older
 * than it (the reader was never shown it). With no honest instant there is no history at all.
 */
final class ForecastHistoryBuilder {

    /** How far before the event the history starts. */
    static final Duration WINDOW = Duration.ofDays(4);

    /** The most points returned. */
    static final int MAX_POINTS = 12;

    /** The change in low cloud toward the sun that counts as real, in percentage points. */
    static final int LOW_CLOUD_STEP = 20;

    static final String MORE_LOW_CLOUD = "more low cloud expected on the horizon";

    static final String LESS_LOW_CLOUD = "less low cloud expected on the horizon";

    private ForecastHistoryBuilder() {
    }

    /**
     * What the card shows now, or showed at the event.
     *
     * @param state the kind of answer
     * @param stars the star, null unless rated
     * @param at    when it became visible, or null when that is not known
     * @param row   the stored row that carried it, or null
     */
    record Served(State state, Integer stars, Instant at, ForecastEvaluationEntity row) {

        /** Nothing is shown. */
        static final Served NOTHING = new Served(State.NOT_RATED, null, null, null);
    }

    /** A point with the low cloud toward the sun of the row behind it, and whether that was the blend's. */
    private record Entry(Point point, Integer solarLow, boolean usedBlend) {

        boolean rated() {
            return point.state() == State.RATED;
        }

        boolean shows(Served served) {
            return point.state() == served.state() && Objects.equals(point.stars(), served.stars());
        }

        boolean sameAs(Entry other) {
            return point.state() == other.point.state()
                    && Objects.equals(point.stars(), other.point.stars())
                    && point.tooChangeable() == other.point.tooChangeable();
        }
    }

    /**
     * Builds the history.
     *
     * @param rows   the slot's scored rows
     * @param skips  the slot's stability skips
     * @param event  the slot's own event instant
     * @param served what the card shows
     * @return the history; {@link ForecastHistory#EMPTY} when there is nothing honest to show
     */
    static ForecastHistory build(List<ForecastEvaluationEntity> rows, List<StabilitySkip> skips,
            Instant event, Served served) {
        List<Entry> entries = stored(rows, skips, event);
        if (!agree(entries, served, event)) {
            return ForecastHistory.EMPTY;
        }
        dropLeadingNotRated(entries);
        if (entries.isEmpty()) {
            return ForecastHistory.EMPTY;
        }
        Change change = lastChange(entries);
        Move move = change == null ? null : change.move();
        String reason = change == null ? null : change.reason();
        thin(entries);
        dropLeadingNotRated(entries);
        return new ForecastHistory(entries.stream().map(Entry::point).toList(), move, reason);
    }

    /**
     * The newest stability skip up to the event, where it was for changeable weather.
     *
     * @param skips the slot's stability skips
     * @param event the slot's own event instant
     * @return when it was recorded; empty when there is no such skip or it was for another reason
     */
    static Optional<Instant> latestChangeableSkip(List<StabilitySkip> skips, Instant event) {
        return skips.stream()
                .filter(skip -> !skip.at().isAfter(event))
                .max(Comparator.comparing(StabilitySkip::at))
                .filter(ForecastHistoryBuilder::tooChangeable)
                .map(StabilitySkip::at);
    }

    /** A skip two or three days ahead means the weather was too changeable to rate. */
    private static boolean tooChangeable(StabilitySkip skip) {
        return skip.daysAhead() != null && (skip.daysAhead() == 2 || skip.daysAhead() == 3);
    }

    /** The stored points inside the window, oldest first. */
    private static List<Entry> stored(List<ForecastEvaluationEntity> rows, List<StabilitySkip> skips,
            Instant event) {
        List<ForecastEvaluationEntity> spoken = rows.stream().filter(ForecastHistoryBuilder::spoke).toList();
        List<Entry> entries = new ArrayList<>();
        for (ForecastEvaluationEntity row : spoken) {
            if (!late(row, spoken, skips)) {
                entries.add(entryOf(row));
            }
        }
        for (StabilitySkip skip : skips) {
            entries.add(new Entry(new Point(skip.at(), State.NOT_RATED, null, tooChangeable(skip)), null, false));
        }
        Instant start = event.minus(WINDOW);
        entries.removeIf(e -> e.point().at().isBefore(start) || e.point().at().isAfter(event));
        entries.sort(Comparator.comparing(e -> e.point().at()));
        return entries;
    }

    /** Whether a row ever said something: scored, not PENDING or ABANDONED, with a rating or a reason. */
    private static boolean spoke(ForecastEvaluationEntity row) {
        return row.getScoredAt() != null && row.getBatchState() != BatchState.PENDING
                && row.getBatchState() != BatchState.ABANDONED
                && EvaluationViewService.hasSomethingToSay(row);
    }

    /**
     * A result that arrived after something newer was already recorded never spoke for the slot: a
     * row submitted later and scored no later than this one, or a stability skip recorded between
     * this row's submission and its scoring.
     */
    private static boolean late(ForecastEvaluationEntity row, List<ForecastEvaluationEntity> spoken,
            List<StabilitySkip> skips) {
        boolean overtaken = spoken.stream().anyMatch(other ->
                other.getForecastRunAt().isAfter(row.getForecastRunAt())
                        && !other.getScoredAt().isAfter(row.getScoredAt()));
        Instant submitted = row.getForecastRunAt().toInstant(ZoneOffset.UTC);
        return overtaken || skips.stream().anyMatch(skip ->
                skip.at().isAfter(submitted) && !skip.at().isAfter(row.getScoredAt()));
    }

    private static Entry entryOf(ForecastEvaluationEntity row) {
        State state = row.getRating() != null ? State.RATED : State.STOOD_DOWN;
        return new Entry(new Point(row.getScoredAt(), state, row.getRating(), false), solarLow(row),
                usedBlend(row));
    }

    private static Integer solarLow(ForecastEvaluationEntity row) {
        return row == null ? null : DirectionalCloudDetails.orEmpty(row.getDirectionalCloud()).getSolarLow();
    }

    private static boolean usedBlend(ForecastEvaluationEntity row) {
        return row != null && row.usedLowCloudBlend();
    }

    /**
     * Makes the last entry match what the card shows.
     *
     * @return false when it cannot be done honestly
     */
    private static boolean agree(List<Entry> entries, Served served, Instant event) {
        while (!entries.isEmpty() && !entries.getLast().shows(served) && served.at() != null
                && !entries.getLast().point().at().isBefore(served.at())) {
            entries.removeLast();
        }
        if (!entries.isEmpty() && entries.getLast().shows(served)) {
            return true;
        }
        if (served.state() == State.NOT_RATED) {
            return entries.isEmpty();
        }
        if (served.at() == null || served.at().isAfter(event)) {
            return false;
        }
        entries.add(new Entry(new Point(served.at(), served.state(), served.stars(), false),
                solarLow(served.row()), usedBlend(served.row())));
        return true;
    }

    private static void dropLeadingNotRated(List<Entry> entries) {
        while (!entries.isEmpty() && entries.getFirst().point().state() == State.NOT_RATED) {
            entries.removeFirst();
        }
    }

    /** The last change of star, and why. */
    private record Change(Move move, String reason) {
    }

    /**
     * The move: from the last rated point before the final run of equal stars to that run's first
     * point, whatever unrated points lie around it.
     */
    private static Change lastChange(List<Entry> entries) {
        int to = -1;
        for (int i = entries.size() - 1; i >= 0; i--) {
            Entry entry = entries.get(i);
            if (!entry.rated()) {
                continue;
            }
            if (to < 0 || entry.point().stars().equals(entries.get(to).point().stars())) {
                to = i;
            } else {
                return change(entries, i, to);
            }
        }
        return null;
    }

    private static Change change(List<Entry> entries, int fromIndex, int toIndex) {
        Entry from = entries.get(fromIndex);
        Entry to = entries.get(toIndex);
        boolean acrossGap = entries.subList(fromIndex + 1, toIndex).stream().anyMatch(e -> !e.rated());
        Move move = new Move(from.point().stars(), to.point().stars(), to.point().at(), acrossGap);
        return new Change(move, acrossGap ? null : reason(from, to));
    }

    private static String reason(Entry from, Entry to) {
        // A blended figure and one of today's are not comparable, so a move between them has no cloud reason.
        if (from.solarLow() == null || to.solarLow() == null || from.usedBlend() != to.usedBlend()) {
            return null;
        }
        int cloudChange = to.solarLow() - from.solarLow();
        boolean fell = to.point().stars() < from.point().stars();
        if (fell && cloudChange >= LOW_CLOUD_STEP) {
            return MORE_LOW_CLOUD;
        }
        if (!fell && cloudChange <= -LOW_CLOUD_STEP) {
            return LESS_LOW_CLOUD;
        }
        return null;
    }

    /**
     * Holds the list to {@value #MAX_POINTS}: first the oldest middles of runs of equal points, so
     * every change survives; only if there are more changes than that, the oldest points.
     */
    private static void thin(List<Entry> entries) {
        int i = 1;
        while (entries.size() > MAX_POINTS && i < entries.size() - 1) {
            if (entries.get(i).sameAs(entries.get(i - 1)) && entries.get(i).sameAs(entries.get(i + 1))) {
                entries.remove(i);
            } else {
                i++;
            }
        }
        while (entries.size() > MAX_POINTS) {
            entries.removeFirst();
        }
    }
}
