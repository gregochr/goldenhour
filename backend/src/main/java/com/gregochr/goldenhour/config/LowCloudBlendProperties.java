package com.gregochr.goldenhour.config;

import lombok.Getter;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.Locale;

/**
 * Bound to the {@code photocast.low-cloud-blend} section of {@code application.yml}
 * (low-cloud-blend-rescue-plan.md, low-cloud-blend-all-days-plan.md).
 *
 * <p>Read once at startup, so flipping it is a configuration change plus a backend restart
 * ({@code PHOTOCAST_LOW_CLOUD_BLEND_MODE}, {@code PHOTOCAST_LOW_CLOUD_BLEND_FURTHER_MODE}). There are
 * two settings, each {@code off} unless configured: {@link #getMode() mode} governs today and
 * tomorrow, {@link #getFurtherMode() further-mode} two and three days ahead; further out there is no
 * blend. In {@code off} and {@code record} no rating, triage result, prompt or served value changes.
 * In {@code rescue} (today and tomorrow only) a slot the rule lets back in is triaged and prompted
 * with the blended low cloud. In {@code two-days} and {@code two-and-three-days} (further-mode only)
 * every slot of those days that has a blend is. An unknown value fails startup.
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

    /** What the blend does two and three days ahead. */
    public enum FurtherMode {
        /** Nothing: those slots have no blend record. */
        OFF,
        /** The blend is recorded beside today's figures. Nothing else changes. */
        RECORD,
        /** {@code record}, and every slot two days ahead takes its sun-side low cloud from the blend. */
        TWO_DAYS,
        /** {@code record}, and every slot two or three days ahead does. */
        TWO_AND_THREE_DAYS
    }

    /** The last day ahead {@link #getMode() mode} governs. */
    private static final int NEAR_MAX_DAYS_AHEAD = 1;

    /** The last day ahead {@link #getFurtherMode() further-mode} governs: the last one with tables. */
    private static final int FURTHER_MAX_DAYS_AHEAD = 3;

    /** The mode for today and tomorrow, {@link Mode#OFF} unless configured. */
    private Mode mode = Mode.OFF;

    /** The mode two and three days ahead, {@link FurtherMode#OFF} unless configured. */
    private FurtherMode furtherMode = FurtherMode.OFF;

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
     * Sets the mode two and three days ahead from its configured text, as {@link #setMode} reads it.
     *
     * @param value {@code off}, {@code record}, {@code two-days} or {@code two-and-three-days}, any case
     * @throws IllegalArgumentException for any other value, which fails startup
     */
    public void setFurtherMode(String value) {
        String text = value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
        this.furtherMode = switch (text) {
            case "off", "false" -> FurtherMode.OFF;
            case "record" -> FurtherMode.RECORD;
            case "two-days" -> FurtherMode.TWO_DAYS;
            case "two-and-three-days" -> FurtherMode.TWO_AND_THREE_DAYS;
            default -> throw new IllegalArgumentException("photocast.low-cloud-blend.further-mode must be off, "
                    + "record, two-days or two-and-three-days, not '" + value + "'");
        };
    }

    /**
     * Whether the four-model request is made: when either setting needs it.
     *
     * @return true when {@code mode} or {@code further-mode} is not {@code off}
     */
    public boolean isRequestingBlend() {
        return isRecording() || furtherMode != FurtherMode.OFF;
    }

    /**
     * Whether {@code mode} records: today and tomorrow.
     *
     * @return true in {@code record} and {@code rescue}
     */
    public boolean isRecording() {
        return mode == Mode.RECORD || mode == Mode.RESCUE;
    }

    /**
     * Whether a slot's blend is recorded, by the setting that governs its day.
     *
     * @param daysAhead UK-civil days from today to the event
     * @return {@code mode}'s answer up to tomorrow, {@code further-mode}'s two and three days ahead,
     *         false beyond
     */
    public boolean recordsSlot(int daysAhead) {
        if (!isFurtherAhead(daysAhead)) {
            return isRecording();
        }
        return daysAhead <= FURTHER_MAX_DAYS_AHEAD && furtherMode != FurtherMode.OFF;
    }

    /**
     * Whether every slot of this day that has a blend takes its sun-side low cloud from it. Never true
     * for today or tomorrow, where only a rescued slot does.
     *
     * @param daysAhead UK-civil days from today to the event
     * @return true two days ahead in {@code two-days}, and two and three days ahead in
     *         {@code two-and-three-days}
     */
    public boolean swapsSlot(int daysAhead) {
        return switch (furtherMode) {
            case TWO_DAYS -> daysAhead == NEAR_MAX_DAYS_AHEAD + 1;
            case TWO_AND_THREE_DAYS -> isFurtherAhead(daysAhead) && daysAhead <= FURTHER_MAX_DAYS_AHEAD;
            case OFF, RECORD -> false;
        };
    }

    /**
     * Whether {@code further-mode} swaps for any day.
     *
     * @return true in {@code two-days} and {@code two-and-three-days}
     */
    public boolean isSwappingFurther() {
        return furtherMode == FurtherMode.TWO_DAYS || furtherMode == FurtherMode.TWO_AND_THREE_DAYS;
    }

    /**
     * Whether a slot is beyond tomorrow, where {@code mode} has no say and nothing is ever rescued.
     *
     * @param daysAhead UK-civil days from today to the event
     * @return true from two days ahead
     */
    public static boolean isFurtherAhead(int daysAhead) {
        return daysAhead > NEAR_MAX_DAYS_AHEAD;
    }

    /**
     * Whether a rescued slot's readings (today or tomorrow) are swapped for the blend's.
     *
     * @return true in {@code rescue}
     */
    public boolean isRescuing() {
        return mode == Mode.RESCUE;
    }
}
