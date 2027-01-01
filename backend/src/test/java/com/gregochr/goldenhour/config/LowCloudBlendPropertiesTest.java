package com.gregochr.goldenhour.config;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.bind.BindException;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.ConfigurationPropertySources;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.env.SystemEnvironmentPropertySource;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Unit tests for {@link LowCloudBlendProperties}, bound as Spring binds it at startup.
 */
class LowCloudBlendPropertiesTest {

    private static LowCloudBlendProperties bindFurther(Object value) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        new Binder(new MapConfigurationPropertySource(Map.of("photocast.low-cloud-blend.further-mode", value)))
                .bind("photocast.low-cloud-blend", Bindable.ofInstance(properties));
        return properties;
    }

    private static LowCloudBlendProperties bind(Object value) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        new Binder(new MapConfigurationPropertySource(Map.of("photocast.low-cloud-blend.mode", value)))
                .bind("photocast.low-cloud-blend", Bindable.ofInstance(properties));
        return properties;
    }

    @Test
    @DisplayName("the mode is off unless configured")
    void defaultsToOff() {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();

        assertThat(properties.getMode()).isEqualTo(LowCloudBlendProperties.Mode.OFF);
        assertThat(properties.isRecording()).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"record", "RECORD", " Record "})
    @DisplayName("record is read in any case and turns recording on")
    void record(String value) {
        assertThat(bind(value).getMode()).isEqualTo(LowCloudBlendProperties.Mode.RECORD);
        assertThat(bind(value).isRecording()).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"rescue", "RESCUE", " Rescue "})
    @DisplayName("rescue records and rescues; record only records")
    void rescue(String value) {
        assertThat(bind(value).getMode()).isEqualTo(LowCloudBlendProperties.Mode.RESCUE);
        assertThat(bind(value).isRecording()).isTrue();
        assertThat(bind(value).isRescuing()).isTrue();
        assertThat(bind("record").isRescuing()).isFalse();
        assertThat(bind("off").isRescuing()).isFalse();
    }

    @Test
    @DisplayName("off, and the boolean YAML makes of an unquoted off, are both off")
    void offAndYamlFalse() {
        assertThat(bind("off").getMode()).isEqualTo(LowCloudBlendProperties.Mode.OFF);
        assertThat(bind(Boolean.FALSE).getMode()).isEqualTo(LowCloudBlendProperties.Mode.OFF);
    }

    @ParameterizedTest
    @ValueSource(strings = {"rescued", "on", "true", ""})
    @DisplayName("any other value fails the binding, and so startup")
    void unknownFailsStartup(String value) {
        assertThatThrownBy(() -> bind(value))
                .isInstanceOf(BindException.class)
                .hasRootCauseInstanceOf(IllegalArgumentException.class)
                .hasRootCauseMessage(
                        "photocast.low-cloud-blend.mode must be off, record or rescue, not '" + value + "'");
    }

    @Test
    @DisplayName("a null value is refused like any unknown one")
    void nullValue() {
        assertThatThrownBy(() -> new LowCloudBlendProperties().setMode(null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("photocast.low-cloud-blend.mode must be off, record or rescue, not 'null'");
    }

    @Test
    @DisplayName("further-mode is off unless configured, and leaves mode alone")
    void furtherDefaultsToOff() {
        assertThat(new LowCloudBlendProperties().getFurtherMode())
                .isEqualTo(LowCloudBlendProperties.FurtherMode.OFF);
        assertThat(new LowCloudBlendProperties().isRequestingBlend()).isFalse();
        assertThat(bind("rescue").getFurtherMode()).isEqualTo(LowCloudBlendProperties.FurtherMode.OFF);
    }

    @ParameterizedTest
    @ValueSource(strings = {"record", "RECORD", " Record "})
    @DisplayName("further-mode record asks for the blend without turning mode on")
    void furtherRecord(String value) {
        LowCloudBlendProperties properties = bindFurther(value);

        assertThat(properties.getFurtherMode()).isEqualTo(LowCloudBlendProperties.FurtherMode.RECORD);
        assertThat(properties.getMode()).isEqualTo(LowCloudBlendProperties.Mode.OFF);
        assertThat(properties.isRequestingBlend()).isTrue();
        assertThat(properties.isRecording()).isFalse();
        assertThat(properties.isRescuing()).isFalse();
    }

    @ParameterizedTest
    @CsvSource({
        "two-days, TWO_DAYS", "TWO-DAYS, TWO_DAYS", " Two-Days , TWO_DAYS",
        "two-and-three-days, TWO_AND_THREE_DAYS", "Two-And-Three-Days, TWO_AND_THREE_DAYS"})
    @DisplayName("the two swapping settings are read in any case, ask for the blend and record days 2 and 3")
    void furtherSwaps(String value, LowCloudBlendProperties.FurtherMode expected) {
        LowCloudBlendProperties properties = bindFurther(value);

        assertThat(properties.getFurtherMode()).isEqualTo(expected);
        assertThat(properties.getMode()).isEqualTo(LowCloudBlendProperties.Mode.OFF);
        assertThat(properties.isRequestingBlend()).isTrue();
        assertThat(properties.isSwappingFurther()).isTrue();
        assertThat(properties.isRescuing()).isFalse();
        assertThat(properties.recordsSlot(2)).isTrue();
        assertThat(properties.recordsSlot(3)).isTrue();
        assertThat(properties.recordsSlot(1)).isFalse();
        assertThat(properties.recordsSlot(4)).isFalse();
    }

    @ParameterizedTest
    @CsvSource({
        "off, -1, false", "off, 2, false", "off, 3, false",
        "record, 2, false", "record, 3, false",
        "two-days, -1, false", "two-days, 0, false", "two-days, 1, false", "two-days, 2, true",
        "two-days, 3, false", "two-days, 4, false",
        "two-and-three-days, 0, false", "two-and-three-days, 1, false", "two-and-three-days, 2, true",
        "two-and-three-days, 3, true", "two-and-three-days, 4, false"})
    @DisplayName("every slot of a day is swapped only where that day's setting says so, never by mode")
    void swapsSlot(String further, int daysAhead, boolean swaps) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode("rescue");
        properties.setFurtherMode(further);

        assertThat(properties.swapsSlot(daysAhead)).isEqualTo(swaps);
    }

    @ParameterizedTest
    @ValueSource(strings = {"off", "record"})
    @DisplayName("off and record never swap further ahead")
    void notSwappingFurther(String value) {
        assertThat(bindFurther(value).isSwappingFurther()).isFalse();
    }

    @Test
    @DisplayName("further-mode off, and the boolean YAML makes of an unquoted off, are both off")
    void furtherOffAndYamlFalse() {
        assertThat(bindFurther("off").getFurtherMode()).isEqualTo(LowCloudBlendProperties.FurtherMode.OFF);
        assertThat(bindFurther(Boolean.FALSE).getFurtherMode()).isEqualTo(LowCloudBlendProperties.FurtherMode.OFF);
    }

    @ParameterizedTest
    @ValueSource(strings = {"rescue", "two_days", "three-days", "on", ""})
    @DisplayName("any other further-mode fails the binding, and so startup")
    void furtherUnknownFailsStartup(String value) {
        assertThatThrownBy(() -> bindFurther(value))
                .isInstanceOf(BindException.class)
                .hasRootCauseInstanceOf(IllegalArgumentException.class)
                .hasRootCauseMessage("photocast.low-cloud-blend.further-mode must be off, record, two-days "
                        + "or two-and-three-days, not '" + value + "'");
    }

    @Test
    @DisplayName("a null further-mode is refused like any unknown one")
    void furtherNullValue() {
        assertThatThrownBy(() -> new LowCloudBlendProperties().setFurtherMode(null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("photocast.low-cloud-blend.further-mode must be off, record, two-days "
                        + "or two-and-three-days, not 'null'");
    }

    @Test
    @DisplayName("both settings are read from their environment variables")
    void environmentVariables() {
        SystemEnvironmentPropertySource environment = new SystemEnvironmentPropertySource(
                StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME,
                Map.of("PHOTOCAST_LOW_CLOUD_BLEND_MODE", "rescue",
                        "PHOTOCAST_LOW_CLOUD_BLEND_FURTHER_MODE", "record"));
        LowCloudBlendProperties properties = new LowCloudBlendProperties();

        new Binder(ConfigurationPropertySources.from(environment))
                .bind("photocast.low-cloud-blend", Bindable.ofInstance(properties));

        assertThat(properties.getMode()).isEqualTo(LowCloudBlendProperties.Mode.RESCUE);
        assertThat(properties.getFurtherMode()).isEqualTo(LowCloudBlendProperties.FurtherMode.RECORD);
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
    @DisplayName("mode governs up to tomorrow, further-mode two and three days ahead, nothing beyond")
    void whichSettingGoverns(String mode, String further, int daysAhead, boolean recorded) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode(mode);
        properties.setFurtherMode(further);

        assertThat(properties.recordsSlot(daysAhead)).isEqualTo(recorded);
        assertThat(LowCloudBlendProperties.isFurtherAhead(daysAhead)).isEqualTo(daysAhead >= 2);
    }
}
