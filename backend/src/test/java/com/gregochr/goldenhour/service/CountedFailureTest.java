package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.CyclePlaceEvidence.FailureKind;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

/** Direct tests of {@link CountedFailure#disabledReason(LocalDateTime)}. */
class CountedFailureTest {

    private static final LocalDateTime FAILED_AT = LocalDateTime.of(2026, 10, 2, 23, 30);

    @Test
    @DisplayName("a collection failure's reason carries the count, the date and the collection phrase")
    void collectionReason() {
        CountedFailure failure = new CountedFailure(new LocationEntity(), 3, FailureKind.COLLECTION);

        assertThat(failure.disabledReason(FAILED_AT)).isEqualTo(
                "Auto-disabled after 3 consecutive failed scheduled runs (last 2026-10-02: "
                        + "data could not be collected).");
    }

    @Test
    @DisplayName("an evaluation failure's reason carries the count, the date and the evaluation phrase")
    void evaluationReason() {
        CountedFailure failure = new CountedFailure(new LocationEntity(), 4, FailureKind.EVALUATION);

        assertThat(failure.disabledReason(FAILED_AT)).isEqualTo(
                "Auto-disabled after 4 consecutive failed scheduled runs (last 2026-10-02: "
                        + "the Claude evaluation request failed).");
    }
}
