package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskUserContext;

import java.util.Comparator;
import java.util.Optional;

/**
 * The order {@code rank_spots} returns spots in, and the forecast-wide pick a slot holds: the pure
 * ordering statics the tools and the stub engine share.
 */
public final class AskPickOrder {

    private AskPickOrder() {
    }

    /** The favourite-blind order: what {@link #rank} gives an asker with no favourites. */
    static final Comparator<AskSnapshot.Candidate> BLIND = rank(AskUserContext.userLess());

    /**
     * The order {@code rank_spots} returns spots in, shared with the stub's ranking of a thread's picks: rating,
     * the forecast's own pick, good water, a tide timed to the event, then (find-and-favourites-plan D4) the
     * asker's favourites, then name. A favourite only ever breaks a tie: the keys above it decide first, so a
     * favourite never beats a higher rating, a pick or a better tide fit.
     *
     * @param user the asker; one with no favourites gets the favourite-blind order
     * @return the comparator
     */
    public static Comparator<AskSnapshot.Candidate> rank(AskUserContext user) {
        return Comparator.<AskSnapshot.Candidate>comparingInt(c -> -c.slot().rating())
                .thenComparingInt(AskPickOrder::pickOrder)
                .thenComparingInt(c -> c.slot().tideGood() ? 0 : 1)
                .thenComparingInt(c -> c.slot().tideAligned() ? 0 : 1)
                .thenComparingInt(c -> user.isFavourite(c.slot().locationId()) ? 0 : 1)
                .thenComparing(c -> c.slot().name(),
                        Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER))
                .thenComparing(c -> c.window().date())
                .thenComparing(c -> c.window().targetType())
                .thenComparingLong(c -> c.slot().locationId());
    }

    private static int pickOrder(AskSnapshot.Candidate c) {
        return pickKind(c).map(kind -> kind == BriefingWindow.PickKind.BEST ? 0 : 1).orElse(2);
    }

    /** Whether this slot is the window's forecast-wide pick, matched by id then by name. */
    static Optional<BriefingWindow.PickKind> pickKind(AskSnapshot.Candidate c) {
        BriefingWindow.Pick pick = c.window().pick();
        if (pick == null) {
            return Optional.empty();
        }
        boolean same = pick.locationId() != null
                ? pick.locationId().equals(c.slot().locationId())
                : pick.locationName() != null && pick.locationName().equals(c.slot().name());
        return same ? Optional.of(pick.kind()) : Optional.empty();
    }
}
