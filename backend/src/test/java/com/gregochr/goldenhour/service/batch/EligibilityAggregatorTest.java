package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.ForecastStability;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins the {@code [BATCH ELIG]} summary line the operators rely on.
 */
class EligibilityAggregatorTest {

    @Test
    void formatSummary_emptyAggregatorReadsNoneOnBothSides() {
        assertThat(new EligibilityAggregator().formatSummary())
                .isEqualTo("included none | excluded none");
    }

    @Test
    void formatSummary_sortsDaysAndCrossTabsStabilityInitials() {
        EligibilityAggregator agg = new EligibilityAggregator();
        agg.recordIncluded(2, ForecastStability.SETTLED);
        agg.recordIncluded(2, ForecastStability.SETTLED);
        agg.recordIncluded(2, ForecastStability.TRANSITIONAL);
        agg.recordIncluded(0, ForecastStability.UNSETTLED);
        agg.recordExcluded(3, ForecastStability.TRANSITIONAL);
        agg.recordExcluded(3, ForecastStability.UNSETTLED);

        assertThat(agg.formatSummary())
                .isEqualTo("included T+0=1(U:1) T+2=3(S:2,T:1) | excluded T+3=2(T:1,U:1)");
    }

    @Test
    void formatSummary_onlyExcludedKeepsIncludedAsNone() {
        EligibilityAggregator agg = new EligibilityAggregator();
        agg.recordExcluded(1, ForecastStability.UNSETTLED);

        assertThat(agg.formatSummary()).isEqualTo("included none | excluded T+1=1(U:1)");
    }
}
