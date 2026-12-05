package com.gregochr.goldenhour.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Direct tests of {@link FailureSweep#blockedReason()}. */
class FailureSweepTest {

    @Test
    @DisplayName("a failed listing blocks the tail, with the cannot-rule-out reason")
    void listingFailed_blocks() {
        FailureSweep sweep = new FailureSweep(0, List.of(), true);

        assertThat(sweep.blockedReason()).isEqualTo(
                "the unsettled runs could not be listed, so no older unresolved cycle can be ruled out");
    }

    @Test
    @DisplayName("a failed listing wins over named unresolved runs")
    void listingFailed_winsOverUnresolved() {
        FailureSweep sweep = new FailureSweep(2, List.of("5 (FAILED)"), true);

        assertThat(sweep.blockedReason()).isEqualTo(
                "the unsettled runs could not be listed, so no older unresolved cycle can be ruled out");
    }

    @Test
    @DisplayName("no unresolved older run and a good listing leaves the tail free")
    void noUnresolved_isNull() {
        assertThat(new FailureSweep(3, List.of(), false).blockedReason()).isNull();
    }

    @Test
    @DisplayName("unresolved older runs are named, comma-separated, in the reason")
    void unresolved_namesRuns() {
        FailureSweep sweep = new FailureSweep(0, List.of("4 (RUNNING)", "5 (FAILED)"), false);

        assertThat(sweep.blockedReason()).isEqualTo(
                "older cycle 4 (RUNNING), 5 (FAILED) still unresolved, and counting this cycle first "
                        + "could disable a place that cycle's success would have reset");
    }
}
