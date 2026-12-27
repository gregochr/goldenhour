package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.CyclePlaceEvidence;
import com.gregochr.goldenhour.model.CyclePlaceEvidence.FailureKind;
import com.gregochr.goldenhour.model.CyclePlaceEvidence.Lane;

import java.util.EnumMap;
import java.util.Map;

/**
 * Per-population tallies of one cycle's evidence, against which a failed place is compared (see
 * {@link LocationFailureService} for the populations).
 */
final class LikeEvidence {

    private final int collectionAttempted;
    private final int collectionOk;
    private final Map<Lane, int[]> lanes;

    private LikeEvidence(int collectionAttempted, int collectionOk, Map<Lane, int[]> lanes) {
        this.collectionAttempted = collectionAttempted;
        this.collectionOk = collectionOk;
        this.lanes = lanes;
    }

    /**
     * Tallies the cycle's evidence: how many places had collection run and how many of those it
     * did not error for, and per lane how many received a Claude result and how many succeeded.
     *
     * @param all every place's evidence for the cycle
     * @return the tallies
     */
    static LikeEvidence of(Iterable<CyclePlaceEvidence> all) {
        int attempted = 0;
        int ok = 0;
        Map<Lane, int[]> lanes = new EnumMap<>(Lane.class);
        for (Lane lane : Lane.values()) {
            lanes.put(lane, new int[2]);
        }
        for (CyclePlaceEvidence e : all) {
            if (e.attempted()) {
                attempted++;
                if (!e.collectionFailed()) {
                    ok++;
                }
            }
            for (Lane lane : Lane.values()) {
                if (e.hasResultIn(lane)) {
                    lanes.get(lane)[0]++;
                }
                if (e.succeededIn(lane)) {
                    lanes.get(lane)[1]++;
                }
            }
        }
        return new LikeEvidence(attempted, ok, lanes);
    }

    /**
     * The kind of failure that may be counted for a failed place, or {@code null} if no kind of
     * failure it has is backed by enough like places that got through. A collection error is
     * preferred when it qualifies.
     *
     * @param place the failed place's evidence
     * @return the countable kind, or {@code null}
     */
    FailureKind countableKind(CyclePlaceEvidence place) {
        if (place.collectionFailed()
                && mostlyThrough(collectionAttempted - 1, collectionOk)) {
            return FailureKind.COLLECTION;
        }
        for (Lane lane : place.failedLanes()) {
            int[] tally = lanes.get(lane);
            if (mostlyThrough(tally[0] - 1, tally[1])) {
                return FailureKind.EVALUATION;
            }
        }
        return null;
    }

    /**
     * At least half (inclusive) of the other like places got through, and there is at least one.
     * The failed place is never itself in the through count, so the caller has already taken it
     * out of the attempted count.
     */
    private static boolean mostlyThrough(int othersAttempted, int throughCount) {
        return othersAttempted > 0 && throughCount * 2 >= othersAttempted;
    }
}
