package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.LowCloudBlendScope;
import com.gregochr.goldenhour.entity.LowCloudBlendSetting;

import java.util.Objects;

/**
 * The two low-cloud blend settings as they stand at one moment
 * (low-cloud-blend-rescue-plan.md, low-cloud-blend-all-days-plan.md, low-cloud-blend-switches-plan.md).
 *
 * <p>{@code near} governs today and tomorrow, {@code further} two and three days ahead; further out there is
 * no blend. At {@code OFF} and {@code RECORD} no rating, triage result, prompt or served value changes. At
 * {@code RESCUE} (near only) a slot the rule lets back in is triaged and prompted with the blended low cloud.
 * At {@code TWO_DAYS} and {@code TWO_AND_THREE_DAYS} (further only) every slot of those days that has a blend
 * is.
 *
 * @param near    today and tomorrow
 * @param further two and three days ahead
 */
public record LowCloudBlendSettings(LowCloudBlendSetting near, LowCloudBlendSetting further) {

    /** Both settings off, which is also what no saved change means. */
    public static final LowCloudBlendSettings ALL_OFF =
            new LowCloudBlendSettings(LowCloudBlendSetting.OFF, LowCloudBlendSetting.OFF);

    /** The last day ahead {@code near} governs. */
    private static final int NEAR_MAX_DAYS_AHEAD = 1;

    /** The last day ahead {@code further} governs: the last one with tables. */
    private static final int FURTHER_MAX_DAYS_AHEAD = 3;

    /**
     * Refuses a setting its scope does not have.
     *
     * @throws IllegalArgumentException for a setting of the other scope
     */
    public LowCloudBlendSettings {
        requireAllowed(LowCloudBlendScope.NEAR, near);
        requireAllowed(LowCloudBlendScope.FURTHER, further);
    }

    private static void requireAllowed(LowCloudBlendScope scope, LowCloudBlendSetting setting) {
        Objects.requireNonNull(setting, "setting");
        if (!scope.allows(setting)) {
            throw new IllegalArgumentException(setting + " is not a setting of " + scope);
        }
    }

    /**
     * Whether the four-model request is made: when either setting needs it.
     *
     * @return true when either is not {@code OFF}
     */
    public boolean isRequestingBlend() {
        return isRecording() || further != LowCloudBlendSetting.OFF;
    }

    /**
     * Whether {@code near} records: today and tomorrow.
     *
     * @return true at {@code RECORD} and {@code RESCUE}
     */
    public boolean isRecording() {
        return near != LowCloudBlendSetting.OFF;
    }

    /**
     * Whether a slot's blend is recorded, by the setting that governs its day.
     *
     * @param daysAhead UK-civil days from today to the event
     * @return {@code near}'s answer up to tomorrow, {@code further}'s two and three days ahead, false beyond
     */
    public boolean recordsSlot(int daysAhead) {
        if (!isFurtherAhead(daysAhead)) {
            return isRecording();
        }
        return daysAhead <= FURTHER_MAX_DAYS_AHEAD && further != LowCloudBlendSetting.OFF;
    }

    /**
     * Whether every slot of this day that has a blend takes its sun-side low cloud from it. Never true for
     * today or tomorrow, where only a rescued slot does.
     *
     * @param daysAhead UK-civil days from today to the event
     * @return true two days ahead at {@code TWO_DAYS}, and two and three days ahead at
     *         {@code TWO_AND_THREE_DAYS}
     */
    public boolean swapsSlot(int daysAhead) {
        return switch (further) {
            case TWO_DAYS -> daysAhead == NEAR_MAX_DAYS_AHEAD + 1;
            case TWO_AND_THREE_DAYS -> isFurtherAhead(daysAhead) && daysAhead <= FURTHER_MAX_DAYS_AHEAD;
            case OFF, RECORD, RESCUE -> false;
        };
    }

    /**
     * Whether {@code further} swaps for any day.
     *
     * @return true at {@code TWO_DAYS} and {@code TWO_AND_THREE_DAYS}
     */
    public boolean isSwappingFurther() {
        return further.changesRatings();
    }

    /**
     * Whether a rescued slot's readings (today or tomorrow) are swapped for the blend's.
     *
     * @return true at {@code RESCUE}
     */
    public boolean isRescuing() {
        return near == LowCloudBlendSetting.RESCUE;
    }

    /**
     * Whether a slot is beyond tomorrow, where {@code near} has no say and nothing is ever rescued.
     *
     * @param daysAhead UK-civil days from today to the event
     * @return true from two days ahead
     */
    public static boolean isFurtherAhead(int daysAhead) {
        return daysAhead > NEAR_MAX_DAYS_AHEAD;
    }
}
