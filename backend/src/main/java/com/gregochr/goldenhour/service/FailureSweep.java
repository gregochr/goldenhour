package com.gregochr.goldenhour.service;

import java.util.List;

/**
 * What a sweep did: how many runs it settled, and the older-than-the-tail runs it left
 * unresolved, which stop that tail counting failures.
 *
 * @param settled         runs claimed and settled
 * @param unresolvedOlder "id (STATUS)" of every run triggered before the tail's own that is
 *                        still unsettled: deferred, failed to settle, or still RUNNING
 * @param listingFailed   whether the unsettled runs could not be listed at all
 */
record FailureSweep(int settled, List<String> unresolvedOlder, boolean listingFailed) {

    /**
     * The reason the tail may not count failures, or {@code null} when it may.
     *
     * @return the reason, or {@code null}
     */
    String blockedReason() {
        if (listingFailed) {
            return "the unsettled runs could not be listed, so no older unresolved cycle can "
                    + "be ruled out";
        }
        if (unresolvedOlder.isEmpty()) {
            return null;
        }
        return "older cycle " + String.join(", ", unresolvedOlder) + " still unresolved, "
                + "and counting this cycle first could disable a place that cycle's success "
                + "would have reset";
    }
}
