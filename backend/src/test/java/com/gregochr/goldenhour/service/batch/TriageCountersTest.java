package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.ForecastStability;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins the {@link TriageCounters} tally arithmetic and that its summary logs without throwing.
 */
class TriageCountersTest {

    @Test
    void totalIncluded_sumsTheFourLanesAndLeavesForcedOut() {
        TriageCounters counters = new TriageCounters();
        counters.includedNear = 3;
        counters.includedFar = 2;
        counters.includedBluebell = 4;
        counters.includedWoodland = 5;
        counters.includedForced = 100;
        counters.skippedTriage = 7;

        assertThat(counters.totalIncluded()).isEqualTo(14);
    }

    @Test
    void totalIncluded_isZeroForAFreshCounter() {
        assertThat(new TriageCounters().totalIncluded()).isZero();
    }

    @Test
    void logSummary_formatsWithAnAggregatorHoldingData() {
        TriageCounters counters = new TriageCounters();
        counters.includedNear = 1;
        counters.skippedStability = 2;
        EligibilityAggregator agg = new EligibilityAggregator();
        agg.recordIncluded(0, ForecastStability.SETTLED);
        agg.recordExcluded(3, ForecastStability.UNSETTLED);

        counters.logSummary(agg);

        assertThat(agg.formatSummary()).isEqualTo("included T+0=1(S:1) | excluded T+3=1(U:1)");
    }
}
