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
    @DisplayName("without the flag (older rows): a rescue whose used figure differs from today's")
    void derivedFromTheRescue(Boolean rescue, Integer used, Integer met, boolean expected) {
        assertThat(LowCloudBlendRecord.usedBlend(null, rescue, used, met)).isEqualTo(expected);
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {
        "true, null, 85, 85, true",
        "true, false, 40, 85, true",
        "true, true, 85, 85, true",
        "false, true, 40, 85, false"})
    @DisplayName("the recorded flag answers, whatever the rescue and the figures say")
    void theFlagAnswers(Boolean flag, Boolean rescue, Integer used, Integer met, boolean expected) {
        assertThat(LowCloudBlendRecord.usedBlend(flag, rescue, used, met)).isEqualTo(expected);
    }

    @Test
    @DisplayName("a row with the flag needs no rescue and no directional reading")
    void entityWithTheFlag() {
        LowCloudBlendDetails used = LowCloudBlendDetails.builder().metSolarLowCloud(85).used(true).build();
        LowCloudBlendDetails notUsed = LowCloudBlendDetails.builder().metSolarLowCloud(85).used(false)
                .rescue(true).build();
        DirectionalCloudDetails same = DirectionalCloudDetails.builder().solarLow(85).build();
        DirectionalCloudDetails changed = DirectionalCloudDetails.builder().solarLow(40).build();

        assertThat(ForecastEvaluationEntity.builder().lowCloudBlend(used).directionalCloud(same).build()
                .usedLowCloudBlend()).isTrue();
        assertThat(ForecastEvaluationEntity.builder().lowCloudBlend(used).build().usedLowCloudBlend()).isTrue();
        assertThat(ForecastEvaluationEntity.builder().lowCloudBlend(notUsed).directionalCloud(changed).build()
                .usedLowCloudBlend()).isFalse();
    }

    @Test
    @DisplayName("a row needs both the blend record and a directional reading")
    void entity() {
        LowCloudBlendDetails blend = LowCloudBlendDetails.builder().metSolarLowCloud(85).blendSolarLowCloud(40)
                .blendFarSolarLowCloud(22).rescue(true).build();
        DirectionalCloudDetails used = DirectionalCloudDetails.builder().solarLow(40).build();

        assertThat(ForecastEvaluationEntity.builder().lowCloudBlend(blend).directionalCloud(used).build()
                .usedLowCloudBlend()).isTrue();
        assertThat(ForecastEvaluationEntity.builder().directionalCloud(used).build().usedLowCloudBlend())
                .isFalse();
        assertThat(ForecastEvaluationEntity.builder().lowCloudBlend(blend).build().usedLowCloudBlend())
                .isFalse();
    }
}
