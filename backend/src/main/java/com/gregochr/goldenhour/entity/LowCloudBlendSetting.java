package com.gregochr.goldenhour.entity;

/**
 * What the low-cloud blend does for one {@link LowCloudBlendScope scope}
 * (low-cloud-blend-rescue-plan.md, low-cloud-blend-all-days-plan.md).
 *
 * <p>Stored by name in {@code low_cloud_blend_change.setting}. A value added later needs a line in
 * {@code LocalH2EnumWidener}'s {@code TARGETS}, so that an existing local H2 file accepts it.
 */
public enum LowCloudBlendSetting {

    /** Nothing: the cloud request is today's and nothing is recorded. */
    OFF,

    /** The four-model cloud request, recorded beside today's figures. Nothing else changes. */
    RECORD,

    /** Today and tomorrow only: record, and a rescued slot's sun-side low cloud comes from the blend. */
    RESCUE,

    /** Further ahead only: record, and every slot two days ahead takes its sun-side low cloud from the blend. */
    TWO_DAYS,

    /** Further ahead only: record, and every slot two or three days ahead does. */
    TWO_AND_THREE_DAYS;

    /**
     * Whether this setting can change a rating.
     *
     * @return true for every setting beyond recording
     */
    public boolean changesRatings() {
        return this == RESCUE || this == TWO_DAYS || this == TWO_AND_THREE_DAYS;
    }
}
