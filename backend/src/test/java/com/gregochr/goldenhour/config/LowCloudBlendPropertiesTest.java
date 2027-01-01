package com.gregochr.goldenhour.config;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.bind.BindException;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Unit tests for {@link LowCloudBlendProperties}, bound as Spring binds it at startup.
 */
class LowCloudBlendPropertiesTest {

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
}
