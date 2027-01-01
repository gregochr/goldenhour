package com.gregochr.goldenhour.model;

/**
 * What the low-cloud blend said about one slot, recorded beside today's figure. The record itself is
 * never prompted or served (low-cloud-blend-rescue-plan.md §4).
 *
 * @param metSolarLowCloud      today's solar-horizon cone low cloud (percent), before any swap
 * @param blendSolarLowCloud    the blended cone after its table, or {@code null} when there was no blend
 * @param blendFarSolarLowCloud the blended far point (226 km) after its table, or {@code null}
 * @param rescue                whether the slot would have been rescued, or {@code null} when there
 *                              was no blend
 */
public record LowCloudBlendRecord(Integer metSolarLowCloud, Integer blendSolarLowCloud,
        Integer blendFarSolarLowCloud, Boolean rescue) {

    /**
     * Whether a slot's readings are the blend's and not today's: the one definition. Derived, not
     * stored: the slot would be rescued, and the solar-horizon figure it used differs from today's
     * (which is always over 60 for a rescue, and the blend's 60 or less). In {@code record} mode the
     * two are equal, so {@code rescue} there means "would have".
     *
     * @param rescue            the recorded rescue flag
     * @param usedSolarLowCloud the solar-horizon low cloud triage and the prompt read
     * @param metSolarLowCloud  today's figure
     * @return true when the blend's figures were used
     */
    public static boolean usedBlend(Boolean rescue, Integer usedSolarLowCloud, Integer metSolarLowCloud) {
        return Boolean.TRUE.equals(rescue) && usedSolarLowCloud != null && metSolarLowCloud != null
                && !usedSolarLowCloud.equals(metSolarLowCloud);
    }
}
