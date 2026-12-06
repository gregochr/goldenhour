package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.Confidence;
import com.gregochr.goldenhour.model.DisplayVerdict;

import java.time.LocalDate;

/**
 * The two judgements {@link BriefingRegionEvaluationRollup#rollUpRegion} makes about a region once its rating
 * statistics are known: the display verdict the sample earns, and the quiet confidence channel.
 *
 * <p>⚠️ The commentary inside these methods is load-bearing and moved with the code from the rollup, see its class
 * comment. Move the code, keep the reasons.
 */
final class BriefingRegionJudgement {

    private BriefingRegionJudgement() {
    }

    /**
     * The region display verdict the voting statistics imply, falling back to the weather triage
     * verdict when the sample is too thin.
     */
    static DisplayVerdict freshVerdictOf(BriefingRegion region, BriefingRatingStats.Stats votingStats,
            boolean sufficientForVerdict, int examined, ConfidenceDeriver.RegionRoster roster) {
        // Below the gate (and with no forced exemption) the region speaks only through the
        // triage fallback: GO/MARGINAL resolve to UNRATED, STANDDOWN to STAND_DOWN. The
        // old WORTH_IT / MAYBE reading let 38 ratings that failed the gate claim "Worth
        // it" on weather alone (unrated-verdict-plan.md U1). verdictEligible() is
        // unchanged, so an UNRATED region is never a BEST BET / ALSO GOOD candidate.
        // The one exception to that fallback: a region the pipeline examined to at least the
        // coverage half and rated NOTHING in was ruled out by the weather (triaged), so it reads
        // STAND_DOWN. The heuristic verdict would say UNRATED, which implies nobody looked; with
        // the near-term triage line at 60% its own 70% horizon stand-down no longer lines up.
        DisplayVerdict freshVerdict;
        if (sufficientForVerdict) {
            freshVerdict = BriefingRatingStats.resolveRegionDisplayVerdict(
                    votingStats, region.verdict());
        } else if (VerdictSampleGate.isExaminedAndUnrated(
                votingStats.count(), examined, roster.voting())) {
            freshVerdict = DisplayVerdict.STAND_DOWN;
        } else {
            freshVerdict = DisplayVerdict.resolve(null, region.verdict());
        }
        return freshVerdict;
    }

    /** The quiet confidence channel for one region; the comments record its three floors. */
    static Confidence confidenceOf(LocalDate date, LocalDate today,
            BriefingRatingStats.Stats coverageStats, BriefingRatingStats.Stats votingStats,
            boolean sufficientForVerdict, ConfidenceDeriver.RegionRoster roster) {
        // Derive the quiet confidence channel from horizon + rating spread/coverage.
        // A region with NOTHING scored yields null, the documented unknown case.
        int daysAhead = (int) (date.toEpochDay() - today.toEpochDay());
        // Coverage denominator counts only slots that COULD carry a rating. A
        // canopy slot is excluded from the sky batch, so counting it would report a
        // permanent, unfixable shortfall and downgrade a wood-bearing region's
        // confidence a band every day — including for the sky locations in it.
        // Keyed on what the slot actually carries, NOT on "is it canopy": an in-season
        // bluebell site IS scored, by the bluebell prompt. See rosterOf for why it is
        // now a denominator alone.
        // The VOTING stats, so the channel qualifies the verdict it is attached to:
        // the spread term stops counting a wood as sky locations disagreeing, which it
        // is not. The coverage term's denominator stays `scoreable` (canopy-inclusive
        // where rated), so for a wood-bearing region the ratio is marginally
        // pessimistic — it can only make the channel more provisional, the safe
        // direction.
        //
        // The FLOOR is not decoration. Handing `derive` empty voting stats returns
        // null, and null does NOT read as "no confidence" on the client:
        // `confidenceUtils.resolveConfidence` is fail-soft and falls back to a
        // horizon-only tier capped at medium. So a region whose only rated slot is a
        // wood — verdict from the triage fallback, no sky score behind it at all —
        // would render MEDIUM where the canopy-inclusive stats could have yielded LOW.
        // That is the channel reading LESS provisional at the moment it knows least,
        // the exact inversion it exists to prevent. Something here was scored and none
        // of it votes: LOW, explicitly.
        //
        // Null is still right where NOTHING is scored — the documented zero-coverage
        // case — and `coverageStats` is what tells the two apart.
        //
        // A third LOW floor, added alongside the verdict-minimum-sample rule: something
        // IS rated (votingStats non-empty) but the sample is not large enough to trust
        // AND no force-evaluation exemption applies. Skipped for an exempt region —
        // "its confidence follows today's rules with no extra floor from this change"
        // (owner decision, 2026-09-29) — because the exemption exists precisely so a
        // forced rating can be believed at face value.
        Confidence confidence;
        if (votingStats.isEmpty() && !coverageStats.isEmpty()) {
            confidence = Confidence.LOW;
        } else if (!votingStats.isEmpty() && !sufficientForVerdict) {
            confidence = Confidence.LOW;
        } else {
            confidence = ConfidenceDeriver.derive(daysAhead, votingStats, roster);
        }
        return confidence;
    }
}
