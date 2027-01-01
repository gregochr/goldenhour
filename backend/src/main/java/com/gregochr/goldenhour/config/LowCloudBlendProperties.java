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
 * {@code record} no rating, triage result, prompt or served value changes. An unknown value fails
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
        RECORD
    }

    /** The mode, {@link Mode#OFF} unless configured. */
    private Mode mode = Mode.OFF;

    /**
     * Sets the mode from its configured text. YAML reads an unquoted {@code off} as the boolean
     * {@code false}, which arrives here as {@code "false"} and means {@code off}.
     *
     * @param value {@code off} or {@code record}, any case
     * @throws IllegalArgumentException for any other value, which fails startup
     */
    public void setMode(String value) {
        String text = value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
        this.mode = switch (text) {
            case "off", "false" -> Mode.OFF;
            case "record" -> Mode.RECORD;
            default -> throw new IllegalArgumentException(
                    "photocast.low-cloud-blend.mode must be off or record, not '" + value + "'");
        };
    }

    /**
     * Whether the four-model request is made and its result recorded.
     *
     * @return true in {@code record}
     */
    public boolean isRecording() {
        return mode == Mode.RECORD;
    }
}
