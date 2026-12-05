package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.CyclePlaceEvidence.FailureKind;

import java.time.LocalDateTime;

/**
 * A place whose failed cycle was counted: the place, the consecutive count the database produced
 * and the kind of failure that counted.
 *
 * @param location the place
 * @param count    its consecutive failure count after this cycle
 * @param kind     the kind of failure that counted
 */
record CountedFailure(LocationEntity location, int count, FailureKind kind) {

    /**
     * Builds the fixed-shape reason stored on a disabled place, e.g. {@code "Auto-disabled after 3
     * consecutive failed scheduled runs (last 2026-10-02: data could not be collected)."}. Built
     * only from a count, a date and a {@link FailureKind} phrase, never from an exception message.
     *
     * @param failedAt when the failure was recorded (only its date is used)
     * @return the reason
     */
    String disabledReason(LocalDateTime failedAt) {
        return "Auto-disabled after " + count + " consecutive failed scheduled runs (last "
                + failedAt.toLocalDate() + ": " + kind.phrase() + ").";
    }
}
