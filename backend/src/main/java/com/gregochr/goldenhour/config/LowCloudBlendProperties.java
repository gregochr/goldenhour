package com.gregochr.goldenhour.config;

import lombok.Getter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.Locale;

/**
 * Bound to the {@code photocast.low-cloud-blend} section of {@code application.yml}
 * (low-cloud-blend-rescue-plan.md).
 *
 * <p>Read once at startup, so flipping it is a configuration change plus a backend restart
 * ({@code PHOTOCAST_LOW_CLOUD_BLEND_MODE}). It defaults to {@link Mode#OFF}. In {@code off} and
 * {@code record} no rating, triage result, prompt or served value changes. In {@code rescue} a slot
 * the rule lets back in is triaged and prompted with the blended low cloud. An unknown value fails
 * startup.
 */
@Component
@ConfigurationProperties(prefix = "photocast.low-cloud-blend")
@Getter
public class LowCloudBlendProperties {

    /** What the blend does. */
    public enum Mode {
        /** Nothing: the cloud request is today's and nothing is recorded. */
        OFF,
        /** The four-model cloud request, recorded beside today's figures. Nothing else changes. */
        RECORD,
        /** {@code record}, and a rescued slot's sun-side low cloud comes from the blend. */
        RESCUE
    }

    /** The mode, {@link Mode#OFF} unless configured. */
    private Mode mode = Mode.OFF;

    /**
     * Sets the mode from its configured text. YAML reads an unquoted {@code off} as the boolean
     * {@code false}, which arrives here as {@code "false"} and means {@code off}.
     *
     * @param value {@code off}, {@code record} or {@code rescue}, any case
     * @throws IllegalArgumentException for any other value, which fails startup
     */
    public void setMode(String value) {
        String text = value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
        this.mode = switch (text) {
            case "off", "false" -> Mode.OFF;
            case "record" -> Mode.RECORD;
            case "rescue" -> Mode.RESCUE;
            default -> throw new IllegalArgumentException(
                    "photocast.low-cloud-blend.mode must be off, record or rescue, not '" + value + "'");
        };
    }

    /**
     * Whether the four-model request is made and its result recorded.
     *
     * @return true in {@code record} and {@code rescue}
     */
    public boolean isRecording() {
        return mode == Mode.RECORD || mode == Mode.RESCUE;
    }

    /**
     * Whether a rescued slot's readings are swapped for the blend's.
     *
     * @return true in {@code rescue}
     */
    public boolean isRescuing() {
        return mode == Mode.RESCUE;
    }
}
