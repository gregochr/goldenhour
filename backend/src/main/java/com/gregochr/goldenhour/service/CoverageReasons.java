package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.service.EvaluationViewService.LatestDisposition;

import java.time.LocalDate;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * Pure fold from the pipeline's own record of what it did with a region's slots to a {@link
 * CoverageReason}. {@code failed} below is {@code SUBMISSION_FAILED} plus {@code SKIPPED_ERROR}
 * plus {@code EVALUATED}/{@code FORCE_EVALUATED} whose cycle has ended. Tried in this order
 * (docs/engineering/tide-facts-followups-plan.md section A.2):
 * <ol>
 *   <li>{@code AWAY}: every scoreable slot is {@code SKIPPED_TRAVEL_DAY};</li>
 *   <li>{@code NOT_ATTEMPTED}: T+4 or later, no slot {@code EVALUATED}, {@code FORCE_EVALUATED} or
 *       {@code SUBMISSION_FAILED}, and collection errors under half the slots (Gate 4 never scores
 *       T+4, whatever the triage mix, and a minority of errors does not change that);</li>
 *   <li>{@code FAILED}: T+3 or earlier, and at least half the slots {@code failed};</li>
 *   <li>T+3 or earlier, every slot skipped by stability, triage or a (minority) error: decided by
 *       majority, because the collector triages BEFORE Gate 4 so an unscored window is usually a
 *       mix. Stability at least as common as triage is {@code NOT_ATTEMPTED} (a tie goes there:
 *       claiming poor weather needs a majority), otherwise {@code STOOD_DOWN};</li>
 *   <li>{@code UNKNOWN}: anything else.</li>
 * </ol>
 * A slot with no entry in the lookup (none recorded, a tie, an unparseable category, a renamed
 * location, a failed lookup) is evidence for nothing, so from T+0 to T+3 it leaves the region
 * {@code UNKNOWN}; at T+4 or later the horizon alone decides. {@code UNKNOWN} is worded AWAITING
 * ("Not scored") by {@link BriefingHonestyFilter}: a record that cannot say why is never read as
 * poor weather.
 */
final class CoverageReasons {

    /** First horizon at which Gate 4 never scores a window. */
    static final int NEVER_SCORED_FROM_DAYS_AHEAD = 4;

    private CoverageReasons() {
    }

    /** How many slots the record gave each category, and how many queued ones are in an ended cycle. */
    private record Tally(Map<DispositionCategory, Integer> counts, int endedSubmitted) {

        int of(DispositionCategory category) {
            return counts.getOrDefault(category, 0);
        }
    }

    /**
     * Whether a region folded to {@link CoverageReason#STOOD_DOWN} was stood down mostly for
     * visibility: strictly more than half of the slots weather triage stood down did so under its
     * visibility rule (fog or heavy mist), so the honesty filter words the blank "Fog forecast"
     * rather than "Too unsettled to forecast". A minority or an exact tie keeps the old wording,
     * the same "claiming a specific cause needs a majority" direction the fold itself takes.
     * Only meaningful for a region {@link #of} returned {@code STOOD_DOWN} for; it changes the
     * wording, never the {@link CoverageReason} (Ask reads that as a stand-down either way).
     *
     * @param scoreableSlots the region's slots that {@link BriefingSlot#couldCarryRating} admits
     * @param date           the window's date
     * @param type           the window's event
     * @param latestBySlot   latest non-cached disposition per {@code location|date|type}
     * @return true when a strict majority of the triage stand-downs were for low visibility
     */
    static boolean fogMajority(List<BriefingSlot> scoreableSlots, LocalDate date, TargetType type,
            Map<String, LatestDisposition> latestBySlot) {
        if (scoreableSlots == null || latestBySlot == null) {
            return false;
        }
        int triaged = 0;
        int lowVisibility = 0;
        for (BriefingSlot slot : scoreableSlots) {
            LatestDisposition latest = latestBySlot.get(
                    EvaluationViewService.stabilitySkipKey(slot.locationName(), date, type));
            if (latest != null && latest.category() == DispositionCategory.SKIPPED_TRIAGED) {
                triaged++;
                if (latest.lowVisibility()) {
                    lowVisibility++;
                }
            }
        }
        return lowVisibility * 2 > triaged;
    }

    /**
     * Folds a region's scoreable slots to a reason.
     *
     * @param scoreableSlots the region's slots that {@link BriefingSlot#couldCarryRating} admits
     * @param date           the window's date
     * @param type           the window's event
     * @param daysAhead      the window's horizon from the UK civil date
     * @param latestBySlot   latest non-cached disposition per {@code location|date|type}
     * @return the reason; {@code UNKNOWN} for no slots or no lookup
     */
    static CoverageReason of(List<BriefingSlot> scoreableSlots, LocalDate date, TargetType type,
            int daysAhead, Map<String, LatestDisposition> latestBySlot) {
        if (scoreableSlots == null || scoreableSlots.isEmpty() || latestBySlot == null) {
            return CoverageReason.UNKNOWN;
        }
        int total = scoreableSlots.size();
        Tally tally = tally(scoreableSlots, date, type, latestBySlot);
        if (tally.of(DispositionCategory.SKIPPED_TRAVEL_DAY) == total) {
            return CoverageReason.AWAY;
        }
        return daysAhead >= NEVER_SCORED_FROM_DAYS_AHEAD
                ? beyondTheHorizon(tally, total) : withinTheHorizon(tally, total);
    }

    /** Counts the recorded slots; one with no entry is counted nowhere. */
    private static Tally tally(List<BriefingSlot> slots, LocalDate date, TargetType type,
            Map<String, LatestDisposition> latestBySlot) {
        Map<DispositionCategory, Integer> counts = new EnumMap<>(DispositionCategory.class);
        int endedSubmitted = 0;
        for (BriefingSlot slot : slots) {
            LatestDisposition latest = latestBySlot.get(
                    EvaluationViewService.stabilitySkipKey(slot.locationName(), date, type));
            if (latest == null) {
                continue;
            }
            counts.merge(latest.category(), 1, Integer::sum);
            if (latest.cycleEnded() && isSubmission(latest.category())) {
                endedSubmitted++;
            }
        }
        return new Tally(counts, endedSubmitted);
    }

    private static boolean isSubmission(DispositionCategory category) {
        return category == DispositionCategory.EVALUATED || category == DispositionCategory.FORCE_EVALUATED;
    }

    /** T+4 or later: NOT_ATTEMPTED, unless something was sent or errors are half or more, then UNKNOWN. */
    private static CoverageReason beyondTheHorizon(Tally tally, int total) {
        boolean errorsAreAMinority = tally.of(DispositionCategory.SKIPPED_ERROR) * 2 < total;
        boolean nothingSent = tally.of(DispositionCategory.EVALUATED) == 0
                && tally.of(DispositionCategory.FORCE_EVALUATED) == 0
                && tally.of(DispositionCategory.SUBMISSION_FAILED) == 0;
        return nothingSent && errorsAreAMinority ? CoverageReason.NOT_ATTEMPTED : CoverageReason.UNKNOWN;
    }

    /** T+3 or earlier: failed by half or more, else every slot skipped decides by majority. */
    private static CoverageReason withinTheHorizon(Tally tally, int total) {
        int errors = tally.of(DispositionCategory.SKIPPED_ERROR);
        int failed = tally.of(DispositionCategory.SUBMISSION_FAILED) + errors + tally.endedSubmitted();
        if (failed * 2 >= total) {
            return CoverageReason.FAILED;
        }
        int stability = tally.of(DispositionCategory.SKIPPED_STABILITY);
        int triaged = tally.of(DispositionCategory.SKIPPED_TRIAGED);
        // Errors are under half here: half or more would already have been FAILED above.
        if (stability + triaged + errors == total) {
            return stability >= triaged ? CoverageReason.NOT_ATTEMPTED
                    : CoverageReason.STOOD_DOWN;
        }
        return CoverageReason.UNKNOWN;
    }
}
