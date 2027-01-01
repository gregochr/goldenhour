package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.LowCloudBlendSetting;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;

import static com.gregochr.goldenhour.service.LowCloudBlendSettingsFixtures.settings;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Unit tests for {@link LowCloudBlendSettings}: what each pair of settings asks of a run.
 */
class LowCloudBlendSettingsTest {

    @Test
    @DisplayName("both off asks for nothing")
    void allOff() {
        assertThat(LowCloudBlendSettings.ALL_OFF).isEqualTo(settings("off", "off"));
        assertThat(LowCloudBlendSettings.ALL_OFF.isRecording()).isFalse();
        assertThat(LowCloudBlendSettings.ALL_OFF.isRequestingBlend()).isFalse();
        assertThat(LowCloudBlendSettings.ALL_OFF.isRescuing()).isFalse();
        assertThat(LowCloudBlendSettings.ALL_OFF.isSwappingFurther()).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"record, false", "rescue, true"})
    @DisplayName("rescue records and rescues; record only records")
    void near(String near, boolean rescuing) {
        assertThat(settings(near, "off").isRecording()).isTrue();
        assertThat(settings(near, "off").isRequestingBlend()).isTrue();
        assertThat(settings(near, "off").isRescuing()).isEqualTo(rescuing);
    }

    @Test
    @DisplayName("further record asks for the blend without turning near on")
    void furtherRecord() {
        LowCloudBlendSettings settings = settings("off", "record");

        assertThat(settings.isRequestingBlend()).isTrue();
        assertThat(settings.isRecording()).isFalse();
        assertThat(settings.isRescuing()).isFalse();
        assertThat(settings.isSwappingFurther()).isFalse();
    }

    @ParameterizedTest
    @CsvSource({"two-days", "two-and-three-days"})
    @DisplayName("the two swapping settings ask for the blend and record days 2 and 3")
    void furtherSwaps(String value) {
        LowCloudBlendSettings settings = settings("off", value);

        assertThat(settings.isRequestingBlend()).isTrue();
        assertThat(settings.isSwappingFurther()).isTrue();
        assertThat(settings.isRescuing()).isFalse();
        assertThat(settings.recordsSlot(2)).isTrue();
        assertThat(settings.recordsSlot(3)).isTrue();
        assertThat(settings.recordsSlot(1)).isFalse();
        assertThat(settings.recordsSlot(4)).isFalse();
    }

    @ParameterizedTest
    @CsvSource({
        "off, -1, false", "off, 2, false", "off, 3, false",
        "record, 2, false", "record, 3, false",
        "two-days, -1, false", "two-days, 0, false", "two-days, 1, false", "two-days, 2, true",
        "two-days, 3, false", "two-days, 4, false",
        "two-and-three-days, 0, false", "two-and-three-days, 1, false", "two-and-three-days, 2, true",
        "two-and-three-days, 3, true", "two-and-three-days, 4, false"})
    @DisplayName("every slot of a day is swapped only where that day's setting says so, never by near")
    void swapsSlot(String further, int daysAhead, boolean swaps) {
        assertThat(settings("rescue", further).swapsSlot(daysAhead)).isEqualTo(swaps);
    }

    @ParameterizedTest
    @CsvSource({
        "off, off, -1, false", "off, off, 0, false", "off, off, 2, false", "off, off, 3, false",
        "record, off, -1, true", "record, off, 0, true", "record, off, 1, true", "record, off, 2, false",
        "record, off, 3, false", "record, off, 4, false",
        "rescue, off, 1, true", "rescue, off, 2, false",
        "off, record, 0, false", "off, record, 1, false", "off, record, 2, true", "off, record, 3, true",
        "off, record, 4, false",
        "rescue, record, 1, true", "rescue, record, 2, true", "rescue, record, 4, false"
    })
    @DisplayName("near governs up to tomorrow, further two and three days ahead, nothing beyond")
    void whichSettingGoverns(String near, String further, int daysAhead, boolean recorded) {
        assertThat(settings(near, further).recordsSlot(daysAhead)).isEqualTo(recorded);
        assertThat(LowCloudBlendSettings.isFurtherAhead(daysAhead)).isEqualTo(daysAhead >= 2);
    }

    @ParameterizedTest
    @EnumSource(value = LowCloudBlendSetting.class, names = {"TWO_DAYS", "TWO_AND_THREE_DAYS"})
    @DisplayName("a further-ahead setting cannot be today and tomorrow's")
    void nearRefusesFurtherSettings(LowCloudBlendSetting setting) {
        assertThatThrownBy(() -> new LowCloudBlendSettings(setting, LowCloudBlendSetting.OFF))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage(setting + " is not a setting of NEAR");
    }

    @Test
    @DisplayName("rescue cannot be two and three days ahead's, and neither may be null")
    void furtherRefusesRescueAndNull() {
        assertThatThrownBy(() -> new LowCloudBlendSettings(LowCloudBlendSetting.OFF, LowCloudBlendSetting.RESCUE))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("RESCUE is not a setting of FURTHER");
        assertThatThrownBy(() -> new LowCloudBlendSettings(null, LowCloudBlendSetting.OFF))
                .isInstanceOf(NullPointerException.class);
        assertThatThrownBy(() -> new LowCloudBlendSettings(LowCloudBlendSetting.OFF, null))
                .isInstanceOf(NullPointerException.class);
    }
}
