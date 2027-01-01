package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.DirectionalCloudDetails;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LowCloudBlendDetails;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The one definition of "this row used the low-cloud blend".
 */
class LowCloudBlendUsedTest {

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "true, 40, 85, true",
        "true, 85, 85, false",
        "false, 40, 85, false",
        "null, 40, 85, false",
        "true, null, 85, false",
        "true, 40, null, false"})
    @DisplayName("a rescue whose used figure differs from today's")
    void usedBlend(Boolean rescue, Integer used, Integer met, boolean expected) {
        assertThat(LowCloudBlendRecord.usedBlend(rescue, used, met)).isEqualTo(expected);
    }

    @Test
    @DisplayName("a row needs both the blend record and a directional reading")
    void entity() {
        LowCloudBlendDetails blend = new LowCloudBlendDetails(85, 40, 22, true, null, null, null, null, null);
        DirectionalCloudDetails used = DirectionalCloudDetails.builder().solarLow(40).build();

        assertThat(ForecastEvaluationEntity.builder().lowCloudBlend(blend).directionalCloud(used).build()
                .usedLowCloudBlend()).isTrue();
        assertThat(ForecastEvaluationEntity.builder().directionalCloud(used).build().usedLowCloudBlend())
                .isFalse();
        assertThat(ForecastEvaluationEntity.builder().lowCloudBlend(blend).build().usedLowCloudBlend())
                .isFalse();
    }
}
